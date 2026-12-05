import assert from "node:assert/strict";
import test from "node:test";
import { renderEmailTemplate, resolveEmailTransport } from "@/services/email";

test("prefers configured SMTP over Gmail", () => {
  const config = resolveEmailTransport({
    SMTP_HOST: "mail.example.test",
    SMTP_PORT: "465",
    SMTP_USER: "sender@example.test",
    SMTP_PASSWORD: "smtp-secret",
    GMAIL_USER: "fallback@gmail.com",
    GMAIL_APP_PASSWORD: "gmail-secret",
  });

  assert.equal(config.provider, "smtp");
  assert.equal(config.secure, true);
  assert.equal(config.from, "sender@example.test");
});

test("uses Gmail only when SMTP credentials are absent", () => {
  const config = resolveEmailTransport({
    GMAIL_USER: "sender@gmail.com",
    GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop",
  });

  assert.equal(config.provider, "gmail");
  assert.equal(config.host, "smtp.gmail.com");
  assert.equal(config.password, "abcdefghijklmnop");
});

test("does not fall back when SMTP is partially configured", () => {
  assert.throws(
    () => resolveEmailTransport({
      SMTP_HOST: "mail.example.test",
      GMAIL_USER: "fallback@gmail.com",
      GMAIL_APP_PASSWORD: "gmail-secret",
    }),
    { message: "Email delivery is not configured." },
  );
});

test("escapes template values and rejects unsafe action URLs", () => {
  const rendered = renderEmailTemplate({
    name: "<script>alert(1)</script>",
    subject: "Verify",
    heading: "Verify",
    message: "Please verify.",
    actionUrl: "https://example.test/verify",
    actionText: "Continue",
  });
  assert.doesNotMatch(rendered.html, /<script>/);
  assert.match(rendered.html, /&lt;script&gt;/);
  assert.throws(() => renderEmailTemplate({
    name: "User",
    subject: "Verify",
    heading: "Verify",
    message: "Please verify.",
    actionUrl: "javascript:alert(1)",
    actionText: "Continue",
  }));
});
