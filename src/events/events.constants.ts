import { MAX_LONG_TEXT_WORDS } from '../common/constants/validation.constants.js';

export const MAX_EVENT_DESCRIPTION_WORDS = MAX_LONG_TEXT_WORDS;
export const PAYOUT_DELAY_DAYS = 7;

export const EVENT_PHASES = [
  'ACTIVE',
  'FINISHED',
  'UPCOMING',
  'ONGOING',
  'ENDED',
  'PAYOUT_READY',
] as const;
export type EventPhase = (typeof EVENT_PHASES)[number];

export const EVENT_SORT_COLUMNS: Record<string, string> = {
  id: 'event.id',
  title: 'event.title',
  city: 'event.city',
  venueName: 'event.venueName',
  startTime: 'event.startTime',
  endTime: 'event.endTime',
  status: 'event.status',
  createdAt: 'event.createdAt',
  updatedAt: 'event.updatedAt',
};
