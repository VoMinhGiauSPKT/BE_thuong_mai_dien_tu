export function resolveEventSupportHotline(
  event?: {
    hotline?: string | null;
    organizer?: { phone?: string | null } | null;
  } | null,
): string | null {
  const eventHotline = event?.hotline?.trim();
  if (eventHotline) return eventHotline;

  const organizerPhone = event?.organizer?.phone?.trim();
  if (organizerPhone) return organizerPhone;

  return null;
}
