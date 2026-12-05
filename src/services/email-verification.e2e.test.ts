import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import net from "node:net";
import test from "node:test";
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

type CapturedMessage = { messages: string[]; server: net.Server; port: number };

async function startSmtpSink(): Promise<CapturedMessage> {
  const messages: string[] = [];
  const server = net.createServer((socket) => {
    let buffer = "";
    let inData = false;
    let authState: "plain" | "username" | "password" | null = null;
    let messageLines: string[] = [];
    socket.setEncoding("utf8");
    socket.write("220 localhost ESMTP test sink\r\n");

    socket.on("data", (chunk: string) => {
      buffer += chunk;
      let end = buffer.indexOf("\r\n");
      while (end !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);

        if (inData) {
          if (line === ".") {
            inData = false;
            messages.push(messageLines.join("\r\n"));
            messageLines = [];
            socket.write("250 2.0.0 queued\r\n");
          } else {
            messageLines.push(line.startsWith("..") ? line.slice(1) : line);
          }
          end = buffer.indexOf("\r\n");
          continue;
        }

        if (authState === "plain") {
          authState = null;
          socket.write("235 2.7.0 authenticated\r\n");
        } else if (authState === "username") {
          authState = "password";
          socket.write("334 UGFzc3dvcmQ6\r\n");
        } else if (authState === "password") {
          authState = null;
          socket.write("235 2.7.0 authenticated\r\n");
        } else if (/^(EHLO|HELO)\b/i.test(line)) {
          socket.write("250-localhost\r\n250-AUTH PLAIN LOGIN\r\n250 SIZE 10485760\r\n");
        } else if (/^AUTH PLAIN\s*$/i.test(line)) {
          authState = "plain";
          socket.write("334 \r\n");
        } else if (/^AUTH PLAIN\s+\S+/i.test(line)) {
          socket.write("235 2.7.0 authenticated\r\n");
        } else if (/^AUTH LOGIN/i.test(line)) {
          authState = "username";
          socket.write("334 VXNlcm5hbWU6\r\n");
        } else if (/^(MAIL FROM|RCPT TO|RSET|NOOP)\b/i.test(line)) {
          socket.write("250 2.0.0 ok\r\n");
        } else if (/^DATA$/i.test(line)) {
          inData = true;
          socket.write("354 end with <CRLF>.<CRLF>\r\n");
        } else if (/^QUIT$/i.test(line)) {
          socket.write("221 2.0.0 bye\r\n");
          socket.end();
        } else {
          socket.write("250 2.0.0 ok\r\n");
        }
        end = buffer.indexOf("\r\n");
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("SMTP test sink did not bind a TCP port.");
  return { messages, server, port: address.port };
}

function getTokenFromMessage(message: string) {
  const decoded = message
    .replace(/=\r?\n/g, "")
    .replace(/=([0-9a-f]{2})/gi, (_match, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  return decoded.match(/#token=([A-Za-z0-9_-]{43})/)?.[1] ?? null;
}

test("registration email verifies once and expired links are rejected", {
  skip: process.env.RUN_EMAIL_VERIFICATION_E2E !== "1",
}, async () => {
  const { db } = await import("@/lib/db");
  const { hashVerificationToken, sendVerificationEmail } = await import("@/services/email-verification");
  const { POST: confirmEmail } = await import("@/app/api/email/verification/confirm/route");
  const { POST: register } = await import("@/app/api/register/route");
  const { POST: resendEmail } = await import("@/app/api/email/verification/resend/route");
  const sink = await startSmtpSink();
  const envKeys = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM"] as const;
  const oldEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  const email = `verification-e2e-${randomUUID()}@example.invalid`;
  let userId: string | undefined;
  let expiredUserId: string | undefined;

  try {
    process.env.SMTP_HOST = "127.0.0.1";
    process.env.SMTP_PORT = String(sink.port);
    process.env.SMTP_USER = "test-user";
    process.env.SMTP_PASSWORD = "test-password";
    process.env.SMTP_FROM = "Avatara Test <test@example.invalid>";

    const registration = await register(new Request("http://localhost/api/register", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "127.0.0.77" },
      body: JSON.stringify({ name: "Verification Test", email, password: "e2e-password-123" }),
    }));
    assert.equal(registration.status, 202);
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    userId = user.id;
    assert.equal(sink.messages.length, 1);

    const firstToken = getTokenFromMessage(sink.messages[0]);
    assert.ok(firstToken, "captured verification email contains a token link");
    const savedToken = await db.verificationToken.findUnique({ where: { userId: user.id } });
    assert.ok(savedToken);
    assert.equal(savedToken.tokenHash, hashVerificationToken(firstToken));
    assert.notEqual(savedToken.tokenHash, firstToken);
    assert.ok(savedToken.expiresAt.getTime() > Date.now());
    assert.equal(await sendVerificationEmail(user.id), "skipped");
    assert.equal(sink.messages.length, 1, "resend cooldown prevents duplicate delivery");

    const earlyResend = await resendEmail(new Request("http://localhost/api/email/verification/resend", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "127.0.0.78" },
      body: JSON.stringify({ email }),
    }));
    assert.equal(earlyResend.status, 202);
    assert.equal(sink.messages.length, 1, "resend respects the account cooldown");

    const duplicateRegistration = await register(new Request("http://localhost/api/register", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "127.0.0.77" },
      body: JSON.stringify({ name: "Duplicate Test", email, password: "e2e-password-123" }),
    }));
    assert.equal(duplicateRegistration.status, registration.status);
    assert.deepEqual(await duplicateRegistration.json(), await registration.json());
    assert.equal(sink.messages.length, 1, "duplicate registration does not send another email");

    await db.user.update({
      where: { id: user.id },
      data: { verificationEmailRequestedAt: new Date(Date.now() - 61_000) },
    });
    const resent = await resendEmail(new Request("http://localhost/api/email/verification/resend", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "127.0.0.78" },
      body: JSON.stringify({ email }),
    }));
    assert.equal(resent.status, 202);
    assert.equal(sink.messages.length, 2);
    const token = getTokenFromMessage(sink.messages[1]);
    assert.ok(token, "resent verification email contains a token link");
    assert.notEqual(token, firstToken);
    const currentToken = await db.verificationToken.findUnique({ where: { userId: user.id } });
    assert.equal(currentToken?.tokenHash, hashVerificationToken(token));

    const oldLink = await confirmEmail(new Request("http://localhost/api/email/verification/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: firstToken }),
    }));
    assert.equal(oldLink.status, 400, "resending invalidates the previous link");

    const confirmed = await confirmEmail(new Request("http://localhost/api/email/verification/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    }));
    assert.equal(confirmed.status, 200);
    assert.ok((await db.user.findUniqueOrThrow({ where: { id: user.id } })).emailVerified);
    assert.equal(await db.verificationToken.findUnique({ where: { userId: user.id } }), null);

    const replay = await confirmEmail(new Request("http://localhost/api/email/verification/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    }));
    assert.equal(replay.status, 400);

    const expiredUser = await db.user.create({ data: { name: "Expired Link Test", email: `expired-${randomUUID()}@example.invalid` } });
    expiredUserId = expiredUser.id;
    const expiredToken = randomBytes(32).toString("base64url");
    await db.verificationToken.create({
      data: {
        userId: expiredUser.id,
        tokenHash: hashVerificationToken(expiredToken),
        expiresAt: new Date(Date.now() - 1000),
      },
    });
    const expired = await confirmEmail(new Request("http://localhost/api/email/verification/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: expiredToken }),
    }));
    assert.equal(expired.status, 400);
    assert.equal((await expired.json()).code, "expired");
  } finally {
    const cleanupIds = [userId, expiredUserId].filter((id): id is string => Boolean(id));
    if (cleanupIds.length) await db.user.deleteMany({ where: { id: { in: cleanupIds } } });
    for (const key of envKeys) {
      const value = oldEnv[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await new Promise<void>((resolve, reject) => sink.server.close((error) => error ? reject(error) : resolve()));
    await db.$disconnect();
  }
});
