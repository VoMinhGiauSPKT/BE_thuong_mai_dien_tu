export const BANNER_SLOT_COUNT = 5;
export const BANNER_DURATION_DAYS = 7;
export const BANNER_PAYMENT_HOLD_HOURS = 24;
export const BANNER_BOOKING_CODE_PREFIX = 'BNR';
export const BANNER_CODE_PATTERN = /BNR\d{8}[A-F0-9]{6}/;

export const BANNER_SORT_COLUMNS: Record<string, string> = {
  id: 'booking.id',
  createdAt: 'booking.createdAt',
  startAt: 'booking.startAt',
  endAt: 'booking.endAt',
  amount: 'booking.amount',
  slotNumber: 'booking.slotNumber',
  paidAt: 'booking.paidAt',
};
