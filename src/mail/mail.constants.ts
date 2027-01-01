export const DEFAULT_MAIL_FROM = 'DGT Events <no-reply@example.com>';
export const DEFAULT_MAIL_OUTPUT_DIR = 'mail-output';
export const MAIL_WEBHOOK_TIMEOUT_MS = 15_000;

export const MOCK_EMAIL_DOMAIN_SUFFIXES = [
  '@example.com',
  '@example.org',
  '@example.net',
  '.local',
  '.test',
] as const;

export type MailProviderKind = 'resend' | 'webhook' | 'smtp' | 'file';
