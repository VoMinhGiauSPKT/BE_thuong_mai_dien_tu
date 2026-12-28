import { EventStatus } from '../events/enums/event-status.enum.js';

export const DEFAULT_COMPLAINTS_PER_PAGE = 10;
export const MIN_COMPLAINT_TITLE_LENGTH = 2;
export const MAX_COMPLAINT_TITLE_LENGTH = 150;
export const MIN_COMPLAINT_CONTENT_LENGTH = 10;
export const MAX_COMPLAINT_CONTENT_LENGTH = 2000;
export const MAX_ORGANIZER_REPLY_LENGTH = 2000;
export const MAX_ADMIN_REPLY_LENGTH = 2000;

export const COMPLAINT_ELIGIBLE_EVENT_STATUSES = [
  EventStatus.PUBLISHED,
  EventStatus.COMPLETED,
] as const;

export const COMPLAINT_SORT_COLUMNS: Record<string, string> = {
  id: 'complaint.id',
  createdAt: 'complaint.createdAt',
  updatedAt: 'complaint.updatedAt',
  status: 'complaint.status',
};
