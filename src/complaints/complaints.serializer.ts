import type { Event } from '../events/entities/event.entity.js';
import type { EventComplaint } from './entities/event-complaint.entity.js';
import { ComplaintStatus } from './enums/complaint-status.enum.js';

export interface UsedTicketTierSummary {
  id: number;
  name: string;
  count: number;
}

export interface AttendedTierSnapshot {
  tierId: number | null;
  tierName: string;
}

export function isCustomerComplaintMutable(
  complaint: Pick<EventComplaint, 'status'>,
): boolean {
  return complaint.status === ComplaintStatus.PENDING;
}

export function serializeComplaintEvent(
  event?: Event | null,
  includeOrganizerDetails = false,
) {
  if (!event) return undefined;

  return {
    id: event.id,
    categoryId: event.categoryId,
    category: event.category
      ? {
          id: event.category.id,
          name: event.category.name,
          slug: event.category.slug,
        }
      : null,
    title: event.title,
    slug: event.slug,
    bannerUrl: event.bannerUrl,
    startTime: event.startTime,
    endTime: event.endTime,
    venueName: event.venueName,
    city: event.city,
    status: event.status,
    organizerName: event.organizer?.organizationName ?? null,
    ...(includeOrganizerDetails && event.organizer
      ? {
          organizer: {
            id: event.organizer.id,
            organizationName: event.organizer.organizationName,
            fullName: event.organizer.fullName,
            email: event.organizer.email,
            phone: event.organizer.phone ?? null,
          },
        }
      : {}),
  };
}

function serializeAttendedTiers(complaint: EventComplaint): {
  attendedTiers: AttendedTierSnapshot[];
  attendedTierNames: string[];
} {
  const rows = Array.isArray(complaint.complaintTicketTiers)
    ? [...complaint.complaintTicketTiers].sort((a, b) => a.id - b.id)
    : [];

  const attendedTiers: AttendedTierSnapshot[] = rows.map((row) => ({
    tierId: row.ticketTierId ?? null,
    tierName: row.tierNameSnapshot,
  }));

  return {
    attendedTiers,
    attendedTierNames: attendedTiers.map((tier) => tier.tierName),
  };
}

function serializeComplaintBase(complaint: EventComplaint) {
  const { attendedTiers, attendedTierNames } =
    serializeAttendedTiers(complaint);

  return {
    id: complaint.id,
    eventId: complaint.eventId,
    target: complaint.target,
    title: complaint.title,
    content: complaint.content,
    imageUrl: complaint.imageUrl,
    attendedTiers,
    attendedTierNames,
    status: complaint.status,
    handledAt: complaint.handledAt,
    createdAt: complaint.createdAt,
    updatedAt: complaint.updatedAt,
  };
}

export function serializeCustomerComplaint(complaint: EventComplaint) {
  const canModify = isCustomerComplaintMutable(complaint);

  return {
    ...serializeComplaintBase(complaint),
    organizerReply: complaint.organizerReply ?? null,
    organizerRepliedAt: complaint.organizerRepliedAt ?? null,
    adminReply: complaint.adminReply ?? null,
    adminRepliedAt: complaint.adminRepliedAt ?? null,
    canEdit: canModify,
    canDelete: canModify,
    isLocked: !canModify,
    event: serializeComplaintEvent(complaint.event),
  };
}

export function serializeOrganizerComplaint(complaint: EventComplaint) {
  return {
    ...serializeComplaintBase(complaint),
    organizerReply: complaint.organizerReply ?? null,
    organizerRepliedAt: complaint.organizerRepliedAt ?? null,
    complainer: complaint.user
      ? {
          id: complaint.user.id,
          fullName: complaint.user.fullName,
        }
      : undefined,
    event: serializeComplaintEvent(complaint.event),
  };
}

export function serializeAdminComplaint(complaint: EventComplaint) {
  return {
    ...serializeComplaintBase(complaint),
    intakeReply: complaint.intakeReply ?? null,
    intakeRepliedAt: complaint.intakeRepliedAt ?? null,
    adminReply: complaint.adminReply ?? null,
    adminRepliedAt: complaint.adminRepliedAt ?? null,
    handledBy: complaint.handledBy,
    handler: complaint.handler
      ? {
          id: complaint.handler.id,
          fullName: complaint.handler.fullName,
        }
      : null,
    complainer: complaint.user
      ? {
          id: complaint.user.id,
          fullName: complaint.user.fullName,
          email: complaint.user.email,
          phone: complaint.user.phone ?? null,
        }
      : undefined,
    event: serializeComplaintEvent(complaint.event, true),
  };
}
