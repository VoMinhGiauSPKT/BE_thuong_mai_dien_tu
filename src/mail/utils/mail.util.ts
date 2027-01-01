import type { ConfigService } from '@nestjs/config';
import { html, type SafeHtml } from '@nestjs/mail';
import {
  MOCK_EMAIL_DOMAIN_SUFFIXES,
  type MailProviderKind,
} from '../mail.constants.js';

export function formatVnDateTime(date: Date): string {
  return new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(date);
}

export function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString('vi-VN')} đ`;
}

export function isMockEmailAddress(email: string): boolean {
  const lower = email.trim().toLowerCase();
  return MOCK_EMAIL_DOMAIN_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

export function resolveMailProvider(config: ConfigService): MailProviderKind {
  const explicit = config
    .get<string>('MAIL_PROVIDER', '')
    .trim()
    .toLowerCase();
  if (
    explicit === 'resend' ||
    explicit === 'webhook' ||
    explicit === 'smtp' ||
    explicit === 'file'
  ) {
    return explicit;
  }
  if (config.get<string>('RESEND_API_KEY', '').trim()) return 'resend';
  if (config.get<string>('GOOGLE_MAIL_WEBHOOK_URL', '').trim()) {
    return 'webhook';
  }
  if (config.get<string>('SMTP_URL', '').trim()) return 'smtp';
  return 'file';
}

export function getFrontendBaseUrl(config: ConfigService): string {
  return config
    .get<string>('FRONTEND_URL', 'http://localhost:3000')
    .replace(/\/+$/, '');
}

export function isSafeHttpUrl(url?: string | null): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function renderEmailShell(params: {
  accentColor: string;
  eyebrow: string;
  heading: string;
  body: SafeHtml;
  footerNote?: string;
}): SafeHtml {
  const footer =
    params.footerNote ??
    'Email được gửi tự động từ hệ thống DGT Events. Vui lòng không trả lời trực tiếp email này.';

  return html`
    <div style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:'Segoe UI',Arial,sans-serif;color:#0f172a;">
      <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0;">
        <div style="padding:20px 24px;background:${params.accentColor};color:#ffffff;">
          <p style="margin:0;font-size:12px;letter-spacing:0.5px;text-transform:uppercase;opacity:0.9;">
            ${params.eyebrow}
          </p>
          <h1 style="margin:6px 0 0 0;font-size:20px;line-height:1.35;">
            ${params.heading}
          </h1>
        </div>
        <div style="padding:24px;">
          ${params.body}
        </div>
        <div style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;text-align:center;">
          ${footer}
        </div>
      </div>
    </div>
  `;
}
