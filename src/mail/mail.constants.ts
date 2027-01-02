export const DEFAULT_MAIL_FROM = 'DGT Events <no-reply@example.com>';
export const DEFAULT_MAIL_OUTPUT_DIR = 'mail-output';
export const MAIL_WEBHOOK_TIMEOUT_MS = 15_000;
export const MAIL_BRAND_PRIMARY = '#0088FF';
export const DEFAULT_MAIL_LOGO_URL =
  'https://res.cloudinary.com/dnksmc937/image/upload/v1798861969/dgt-events/email/dgt-logo.png';

export const MOCK_EMAIL_DOMAIN_SUFFIXES = [
  '@example.com',
  '@example.org',
  '@example.net',
  '.local',
  '.test',
] as const;

export type MailProviderKind = 'resend' | 'webhook' | 'smtp' | 'file';
