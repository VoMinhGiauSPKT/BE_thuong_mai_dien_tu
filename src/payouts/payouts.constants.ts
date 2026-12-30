export const PAYOUT_DELAY_DAYS = 7;

export const PAYOUT_TABS = ['NOT_DUE', 'DUE', 'PAID'] as const;
export type PayoutTab = (typeof PAYOUT_TABS)[number];

export const PAYOUT_SORT_COLUMNS: Record<string, string> = {
  id: 'event.id',
  title: 'event.title',
  endTime: 'event.endTime',
  createdAt: 'event.createdAt',
};
