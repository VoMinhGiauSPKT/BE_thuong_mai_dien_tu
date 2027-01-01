import { resolveEventSupportHotline } from '../common/utils/hotline.util.js';
import type { TicketTier } from './entities/ticket-tier.entity.js';
import type { Ticket } from './entities/ticket.entity.js';

export { resolveEventSupportHotline };

export function serializeTicketTier(tier: TicketTier, heldQuantity = 0) {
  return {
    id: tier.id,
    eventId: tier.eventId,
    name: tier.name,
    price: tier.price,
    totalQuantity: tier.totalQuantity,
    soldQuantity: tier.soldQuantity,
    availableQuantity: Math.max(
      0,
      tier.totalQuantity - tier.soldQuantity - heldQuantity,
    ),
    mapShape: tier.mapShape ?? null,
    createdAt: tier.createdAt,
    updatedAt: tier.updatedAt,
  };
}

export function serializeMyTicket(ticket: Ticket) {
  return {
    id: ticket.id,
    orderId: ticket.orderId,
    orderItemId: ticket.orderItemId,
    eventId: ticket.eventId,
    userId: ticket.userId,
    ticketTierId: ticket.ticketTierId,
    ticketCode: ticket.ticketCode,
    status: ticket.status,
    checkedInAt: ticket.checkedInAt,
    createdAt: ticket.createdAt,
    event: ticket.event
      ? {
          id: ticket.event.id,
          title: ticket.event.title,
          slug: ticket.event.slug,
          bannerUrl: ticket.event.bannerUrl,
          startTime: ticket.event.startTime,
          endTime: ticket.event.endTime,
          venueName: ticket.event.venueName,
          address: ticket.event.address,
          city: ticket.event.city,
          organizerName: ticket.event.organizer?.organizationName ?? null,
          supportHotline: resolveEventSupportHotline(ticket.event),
        }
      : undefined,
    ticketTier: ticket.ticketTier
      ? {
          id: ticket.ticketTier.id,
          name: ticket.ticketTier.name,
          price: ticket.ticketTier.price,
        }
      : undefined,
    order: ticket.order
      ? {
          id: ticket.order.id,
          orderCode: ticket.order.orderCode,
          status: ticket.order.status,
          paidAt: ticket.order.paidAt,
        }
      : undefined,
  };
}
