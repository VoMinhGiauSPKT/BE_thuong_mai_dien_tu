import { EventStatus } from '../events/enums/event-status.enum.js';

export const DEFAULT_STAFF_REPORTS_PER_PAGE = 10;
export const STAFF_REPORT_ORDER_SEARCH_LIMIT = 100;
export const MAX_STAFF_REPORT_ORDERS = 100;
export const MIN_STAFF_REPORT_NOTE_LENGTH = 2;
export const MAX_STAFF_REPORT_NOTE_LENGTH = 2000;
export const MAX_ORGANIZER_REPORT_NOTE_LENGTH = 2000;

export const STAFF_REPORT_ELIGIBLE_EVENT_STATUSES = [
  EventStatus.PUBLISHED,
] as const;

export const STAFF_REPORT_SORT_COLUMNS: Record<string, string> = {
  id: 'report.id',
  createdAt: 'report.createdAt',
  updatedAt: 'report.updatedAt',
  status: 'report.status',
};
