export const PAYOUT_TABS = ['NOT_DUE', 'DUE', 'PAID'] as const;
export type PayoutTab = (typeof PAYOUT_TABS)[number];
