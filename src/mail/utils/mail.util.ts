import type { ConfigService } from '@nestjs/config';
import { html, type SafeHtml } from '@nestjs/mail';
import {
  DEFAULT_MAIL_LOGO_URL,
  MAIL_BRAND_PRIMARY,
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

export function formatNumberVnd(amount: number): string {
  return Math.round(amount).toLocaleString('vi-VN');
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
  accentColor?: string;
  eyebrow: string;
  heading: string;
  subtitle?: string;
  logoUrl?: string;
  body: SafeHtml;
  footerNote?: string;
}): SafeHtml {
  const accentColor = params.accentColor ?? MAIL_BRAND_PRIMARY;
  const resolvedLogoUrl = isSafeHttpUrl(params.logoUrl)
    ? params.logoUrl
    : DEFAULT_MAIL_LOGO_URL;
  const footer =
    params.footerNote ??
    'Email được gửi tự động từ hệ thống DGT Events. Vui lòng không trả lời trực tiếp email này.';
  const subtitleHtml = params.subtitle
    ? html`<p style="margin:3px 0 0 0;font-size:12px;color:#64748b;">${params.subtitle}</p>`
    : '';

  return html`
    <div style="margin:0;padding:12px 8px;background:#f8fafc;font-family:'Segoe UI',Arial,sans-serif;color:#0f172a;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;box-sizing:border-box;">
      <table role="presentation" style="width:100%;max-width:600px;margin:0 auto;border-collapse:collapse;background:#ffffff;border:1px solid #cbd5e1;border-radius:0;">
        <tbody>
          <tr>
            <td style="padding:14px 16px 12px 16px;border-bottom:1px solid #e2e8f0;">
              <table role="presentation" style="width:100%;border-collapse:collapse;table-layout:fixed;">
                <tbody>
                  <tr>
                    <td style="vertical-align:top;padding-right:10px;word-wrap:break-word;overflow-wrap:anywhere;">
                      <p style="margin:0;font-size:14px;font-weight:800;letter-spacing:0.4px;color:#0b2447;">
                        DGT EVENTS
                      </p>
                      ${subtitleHtml}
                      <p style="margin:8px 0 0 0;font-size:11px;font-weight:700;letter-spacing:0.3px;text-transform:uppercase;color:${accentColor};line-height:1.35;">
                        ${params.eyebrow}
                      </p>
                      <h1 style="margin:3px 0 0 0;font-size:15px;font-weight:800;line-height:1.35;color:#0f172a;word-break:break-word;overflow-wrap:anywhere;">
                        ${params.heading}
                      </h1>
                    </td>
                    <td style="width:48px;vertical-align:top;text-align:right;">
                      <img
                        src="${resolvedLogoUrl}"
                        alt="DGT Events"
                        width="44"
                        height="44"
                        style="display:block;width:44px;height:44px;border-radius:0;border:0;margin-left:auto;"
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:14px 16px;word-wrap:break-word;overflow-wrap:anywhere;">
              ${params.body}
            </td>
          </tr>
          <tr>
            <td style="padding:12px 16px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;line-height:1.5;">
              ${footer}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  `;
}

export function renderHeroEmailShell(params: {
  heroBgStart: string;
  heroBgEnd: string;
  accentColor: string;
  badgeText: string;
  heroTitle: string;
  heroSubtitle: string;
  logoUrl?: string;
  body: SafeHtml;
  closingText?: string;
  footerNote?: string;
}): SafeHtml {
  const resolvedLogoUrl = isSafeHttpUrl(params.logoUrl)
    ? params.logoUrl
    : DEFAULT_MAIL_LOGO_URL;
  const closing =
    params.closingText ??
    'Hy vọng bạn sẽ có những trải nghiệm thật tuyệt vời cùng DGT Events!';
  const footer =
    params.footerNote ??
    'Email được gửi tự động từ hệ thống DGT Events · Vui lòng không trả lời trực tiếp email này.';

  return html`
    <div style="margin:0;padding:12px 8px;background:#f1f5f9;font-family:'Segoe UI',Arial,sans-serif;color:#0f172a;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;box-sizing:border-box;">
      <table role="presentation" style="width:100%;max-width:600px;margin:0 auto;border-collapse:collapse;background:#ffffff;border:1px solid #cbd5e1;border-radius:0;">
        <tbody>
          <tr>
            <td style="padding:26px 20px 24px 20px;background:${params.heroBgStart};background-image:linear-gradient(135deg, ${params.heroBgStart} 0%, ${params.heroBgEnd} 100%);text-align:center;">
              <img
                src="${resolvedLogoUrl}"
                alt="DGT Events"
                width="54"
                height="54"
                style="display:block;width:54px;height:54px;margin:0 auto 12px auto;border-radius:0;background:#ffffff;padding:3px;border:0;"
              />
              <p style="display:inline-block;margin:0 0 10px 0;padding:4px 12px;border-radius:0;background:rgba(255,255,255,0.16);border:1px solid rgba(255,255,255,0.4);font-size:10px;font-weight:700;letter-spacing:0.9px;text-transform:uppercase;color:#ffffff;">
                ${params.badgeText}
              </p>
              <h1 style="margin:0;font-size:21px;font-weight:800;line-height:1.3;color:#ffffff;word-break:break-word;overflow-wrap:anywhere;">
                ${params.heroTitle}
              </h1>
              <p style="margin:8px auto 0 auto;max-width:440px;font-size:13px;line-height:1.45;color:rgba(255,255,255,0.9);word-break:break-word;">
                ${params.heroSubtitle}
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:22px 20px 18px 20px;word-wrap:break-word;overflow-wrap:anywhere;">
              ${params.body}
              <p style="margin:20px 0 0 0;font-size:13px;line-height:1.55;color:#475569;border-top:1px solid #f1f5f9;padding-top:14px;">
                ${closing}
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:12px 20px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;text-align:center;line-height:1.5;">
              ${footer}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  `;
}
