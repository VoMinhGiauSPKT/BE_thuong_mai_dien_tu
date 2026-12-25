export const MAX_ORDER_ITEMS = 20;
export const MAX_TICKETS_PER_ITEM = 50;
export const DEFAULT_PAYMENT_METHOD = 'MOCK';
export const VIETQR_PAYMENT_METHOD = 'VIETQR';
export const FREE_VOUCHER_PAYMENT_METHOD = 'FREE_VOUCHER';
export const PLATFORM_FEE_RATE = 0.05;
export const DEFAULT_ORDER_HOLD_MINUTES = 15;
export const EXPIRE_PENDING_BATCH_SIZE = 50;
export const SUSPICIOUS_CANCEL_THRESHOLD = 3;
export const SUSPICIOUS_CANCEL_WINDOW_HOURS = 24;

export const ORDER_SORT_COLUMNS: Record<string, string> = {
  id: 'order.id',
  orderCode: 'order.orderCode',
  totalAmount: 'order.totalAmount',
  status: 'order.status',
  paidAt: 'order.paidAt',
  createdAt: 'order.createdAt',
};
