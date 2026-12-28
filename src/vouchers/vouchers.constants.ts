export const MAX_ORGANIZER_DISCOUNT_PERCENT = 50;
export const MAX_PLATFORM_DISCOUNT_PERCENT = 100;
export const MAX_CODES_PER_VOUCHER = 1000;
export const MIN_VIETQR_AMOUNT = 2000;
export const VOUCHER_PLATFORM_FEE_RATE = 0.05;
export const VOUCHER_CODE_REGEX = /^[A-Z0-9_-]{3,40}$/;
export const CODE_RANDOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_RANDOM_LENGTH = 6;

export const VOUCHER_SORT_COLUMNS: Record<string, string> = {
  id: 'voucher.id',
  code: 'voucher.code',
  name: 'voucher.name',
  usedCount: 'voucher.usedCount',
  usageLimit: 'voucher.usageLimit',
  startAt: 'voucher.startAt',
  endAt: 'voucher.endAt',
  createdAt: 'voucher.createdAt',
};

export const VOUCHER_CODE_SORT_COLUMNS: Record<string, string> = {
  id: 'vc.id',
  code: 'vc.code',
  status: 'vc.status',
  usedAt: 'vc.usedAt',
  createdAt: 'vc.createdAt',
};
