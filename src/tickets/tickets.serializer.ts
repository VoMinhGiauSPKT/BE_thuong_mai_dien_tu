import type { TicketTier } from './entities/ticket-tier.entity.js';

export function serializeTicketTier(tier: TicketTier) {
  return {
    id: tier.id,
    eventId: tier.eventId,
    name: tier.name,
    price: tier.price,
    totalQuantity: tier.totalQuantity,
    soldQuantity: tier.soldQuantity,
    availableQuantity: Math.max(0, tier.totalQuantity - tier.soldQuantity),
    createdAt: tier.createdAt,
    updatedAt: tier.updatedAt,
  };
}
