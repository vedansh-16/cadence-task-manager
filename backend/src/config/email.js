import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

let smtpTransporter = null;

function getTransporter() {
  if (!smtpTransporter && env.SMTP_ENABLED) {
    smtpTransporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
      connectionTimeout: 10000,
      socketTimeout: 15000,
    });
  }
  return smtpTransporter;
}

/**
 * Sends a transactional email via configured provider (Resend HTTPS API, Nodemailer SMTP, or safe dev logger).
 * Never silently swallows real provider failures in production.
 */
export async function sendEmail({ to, subject, text, html }) {
  if (env.IS_TEST) {
    return { delivered: true, provider: 'test', messageId: `test-${Date.now()}` };
  }

  if (env.RESEND_ENABLED) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.EMAIL_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: [to],
        subject,
        text,
        html,
      }),
    });
    if (!response.ok) {
      const errBody = await response.text();
      throw new Error(`Email API error (${response.status}): ${errBody.slice(0, 200)}`);
    }
    const data = await response.json();
    return { delivered: true, provider: 'resend', messageId: data.id };
  }

  if (env.SMTP_ENABLED) {
    const transporter = getTransporter();
    const info = await transporter.sendMail({
      from: env.EMAIL_FROM,
      to,
      subject,
      text,
      html,
    });
    return { delivered: true, provider: 'smtp', messageId: info.messageId };
  }

  if (env.IS_PROD) {
    throw new Error(
      'Email provider is not configured. Set SMTP_* or EMAIL_PROVIDER=resend with EMAIL_API_KEY.'
    );
  }

  // Development-only safe fallback: log metadata and subject (never log secrets in production)
  logger.info(
    {
      emailPreview: {
        to,
        subject,
        text,
      },
    },
    'Dev email logged (configure SMTP_* or EMAIL_API_KEY for live delivery)'
  );
  return { delivered: true, provider: 'dev-log', messageId: `dev-${Date.now()}` };
}

export function buildEmailLayout({ heading, bodyLines, actionLabel, actionUrl, footerNote }) {
  const escapedHeading = escapeHtml(heading);
  const paragraphsHtml = bodyLines.map((line) => `<p style="margin:0 0 12px;color:#3f3f46;font-size:14px;line-height:1.55;">${escapeHtml(line)}</p>`).join('');
  const ctaHtml =
    actionLabel && actionUrl
      ? `<p style="margin:20px 0;"><a href="${escapeHtml(actionUrl)}" style="display:inline-block;background:#4F46E5;color:#ffffff;text-decoration:none;font-size:14px;font-weight:500;padding:10px 18px;border-radius:6px;">${escapeHtml(actionLabel)}</a></p>`
      : '';
  const footer = escapeHtml(
    footerNote || 'You received this email because of activity in your Cadence workspace.'
  );

  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f7f8fa;font-family:Inter,system-ui,-apple-system,sans-serif;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e4e4e7;border-radius:8px;padding:28px;">
    <div style="font-size:13px;font-weight:600;color:#4F46E5;letter-spacing:0.02em;margin-bottom:16px;">Cadence</div>
    <h1 style="margin:0 0 14px;font-size:18px;font-weight:600;color:#18181b;">${escapedHeading}</h1>
    ${paragraphsHtml}
    ${ctaHtml}
    <hr style="border:none;border-top:1px solid #e4e4e7;margin:24px 0 14px;" />
    <p style="margin:0;font-size:12px;color:#71717a;line-height:1.5;">${footer}</p>
  </div></body></html>`;

  const text = [heading, '', ...bodyLines, actionUrl ? `\n${actionLabel}: ${actionUrl}` : '', '', footer]
    .filter(Boolean)
    .join('\n');

  return { html, text };
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
