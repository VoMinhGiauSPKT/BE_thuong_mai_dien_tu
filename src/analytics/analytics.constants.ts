import { TrackingEventName } from './enums/tracking-event-name.enum.js';

export const VISIT_DEDUP_WINDOW_MS = 30 * 60 * 1000;
export const EVENT_DEDUP_WINDOW_MS = 10 * 60 * 1000;
export const TOP_CAMPAIGNS_LIMIT = 8;

export const DEDUPED_TRACKING_EVENTS = new Set<TrackingEventName>([
  TrackingEventName.VIEW_EVENT,
  TrackingEventName.ADD_TO_CART,
]);
