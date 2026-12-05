import nodemailer from "nodemailer";

type Provider = "smtp" | "gmail" | "none";
type FailureKind = "configuration" | "delivery";

export class EmailDeliveryError extends Error {
  constructor(
    readonly provider: Provider,
    readonly kind: FailureKind,
  ) {
    super(kind === "configuration" ? "Email delivery is not configured." : "Email delivery failed.");
    this.name = "EmailDeliveryError";
  }
}

export interface EmailTransportConfig {
  provider: Exclude<Provider, "none">;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
  from: string;
}

export function resolveEmailTransport(env: Readonly<Record<string, string | undefined>> = process.env): EmailTransportConfig {
  const host = env.SMTP_HOST?.trim() ?? "";
  const user = env.SMTP_USER?.trim() ?? "";
  const password = env.SMTP_PASSWORD ?? "";
  const hasSmtpCredentials = Boolean(host || user || password);

  if (hasSmtpCredentials) {
    if (!host || !user || !password.trim()) throw new EmailDeliveryError("smtp", "configuration");
    const portText = env.SMTP_PORT?.trim() ?? "";
    const port = portText ? Number(portText) : 587;
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new EmailDeliveryError("smtp", "configuration");
    return {
      provider: "smtp",
      host,
      port,
      secure: port === 465,
      user,
      password,
      from: env.SMTP_FROM?.trim() || user,
    };
  }

  const gmailUser = env.GMAIL_USER?.trim() ?? "";
  const gmailPassword = (env.GMAIL_APP_PASSWORD ?? "").replace(/\s/g, "");
  if (!gmailUser || !gmailPassword) throw new EmailDeliveryError("none", "configuration");
  return {
    provider: "gmail",
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    user: gmailUser,
    password: gmailPassword,
    from: gmailUser,
  };
}

export interface TransactionalEmail {
  to: string;
  name: string;
  subject: string;
  heading: string;
  message: string;
  actionUrl: string;
  actionText: string;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char] ?? char);
}

export function renderEmailTemplate(data: Omit<TransactionalEmail, "to">) {
  let actionUrl: URL;
  try {
    actionUrl = new URL(data.actionUrl);
  } catch {
    throw new Error("Email action URL must be an absolute URL.");
  }
  if (actionUrl.protocol !== "https:" && actionUrl.protocol !== "http:") {
    throw new Error("Email action URL must use HTTP or HTTPS.");
  }

  const variables: Record<string, string> = {
    name: escapeHtml(data.name),
    subject: escapeHtml(data.subject),
    heading: escapeHtml(data.heading),
    message: escapeHtml(data.message).replace(/\r?\n/g, "<br>"),
    actionUrl: escapeHtml(actionUrl.href),
    actionText: escapeHtml(data.actionText),
  };
  const template = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>{{subject}}</title>
  </head>
  <body style="margin:0;background:#f3f4f6;color:#111827;font-family:Arial,Helvetica,sans-serif">
    <div style="display:none;max-height:0;overflow:hidden">{{subject}}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f4f6;padding:32px 12px">
      <tr><td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#fff;border-radius:16px;overflow:hidden">
          <tr><td style="padding:28px 32px;background:#111827;color:#fff">
            <div style="font-size:20px;font-weight:700;letter-spacing:2px"><span style="display:inline-block;margin-right:8px;padding:5px 9px;border-radius:8px;background:#a3e635;color:#111827">A</span>AVATARA</div>
          </td></tr>
          <tr><td style="padding:36px 32px">
            <h1 style="margin:0 0 20px;font-size:26px;line-height:1.3">{{heading}}</h1>
            <p style="margin:0 0 16px;font-size:16px;line-height:1.6">Hi {{name}},</p>
            <p style="margin:0 0 28px;color:#374151;font-size:16px;line-height:1.7">{{message}}</p>
            <p style="margin:0 0 28px">
              <a href="{{actionUrl}}" style="display:inline-block;padding:13px 22px;border-radius:8px;background:#84cc16;color:#111827;font-size:15px;font-weight:700;text-decoration:none">{{actionText}}</a>
            </p>
            <p style="margin:0 0 8px;color:#6b7280;font-size:13px;line-height:1.6">If the button doesn't work, copy and paste this link into your browser:</p>
            <p style="margin:0;word-break:break-all;font-size:13px;line-height:1.6"><a href="{{actionUrl}}" style="color:#4d7c0f">{{actionUrl}}</a></p>
          </td></tr>
          <tr><td style="padding:20px 32px;background:#f9fafb;color:#6b7280;font-size:12px;line-height:1.6">
            You received this message because an action was requested for your Avatara account.<br>
            &copy; ${new Date().getFullYear()} Avatara. All rights reserved.
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
  const html = template.replace(/\{\{(name|subject|heading|message|actionUrl|actionText)\}\}/g, (_match, key: string) => variables[key]);
  const text = `${data.heading}\n\nHi ${data.name},\n\n${data.message}\n\n${data.actionText}: ${actionUrl.href}\n\nIf you did not request this, you can ignore this email.\n\n© ${new Date().getFullYear()} Avatara`;
  return { html, text };
}

export async function sendTransactionalEmail(data: TransactionalEmail) {
  const config = resolveEmailTransport();
  const { html, text } = renderEmailTemplate(data);
  try {
    const transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: { user: config.user, pass: config.password },
    });
    await transporter.sendMail({ from: config.from, to: data.to, subject: data.subject, html, text });
  } catch {
    throw new EmailDeliveryError(config.provider, "delivery");
  }
}
