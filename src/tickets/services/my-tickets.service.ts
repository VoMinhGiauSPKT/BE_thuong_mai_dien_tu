import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { paginateArray, toLikePattern } from '../../common/utils/query.util.js';
import { GetMyTicketEventsQueryDto } from '../dto/get-my-ticket-events-query.dto.js';
import { Ticket } from '../entities/ticket.entity.js';
import { TicketStatus } from '../enums/ticket-status.enum.js';
import { DEFAULT_MY_TICKET_EVENTS_PER_PAGE } from '../tickets.constants.js';
import { serializeMyTicket } from '../tickets.serializer.js';

@Injectable()
export class MyTicketsService {
  constructor(
    @InjectRepository(Ticket)
    private readonly ticketRepo: Repository<Ticket>,
  ) {}

  async getMyTickets(userId: number, eventId?: number) {
    const qb = this.ticketRepo
      .createQueryBuilder('ticket')
      .leftJoin('ticket.event', 'event')
      .addSelect([
        'event.id',
        'event.title',
        'event.slug',
        'event.bannerUrl',
        'event.hotline',
        'event.startTime',
        'event.endTime',
        'event.venueName',
        'event.address',
        'event.city',
      ])
      .leftJoin('event.organizer', 'organizer')
      .addSelect([
        'organizer.id',
        'organizer.organizationName',
        'organizer.phone',
      ])
      .leftJoin('ticket.ticketTier', 'ticketTier')
      .addSelect(['ticketTier.id', 'ticketTier.name', 'ticketTier.price'])
      .leftJoin('ticket.order', 'order')
      .addSelect([
        'order.id',
        'order.orderCode',
        'order.status',
        'order.paidAt',
      ])
      .where('ticket.userId = :userId', { userId });

    if (eventId !== undefined && Number.isInteger(eventId) && eventId > 0) {
      qb.andWhere('ticket.eventId = :eventId', { eventId });
    }

    const tickets = await qb.orderBy('ticket.createdAt', 'DESC').getMany();
    return tickets.map(serializeMyTicket);
  }

  async getMyTicketEvents(userId: number, query: GetMyTicketEventsQueryDto) {
    const page = query.page ?? 1;
    const perPage = query.perPage ?? DEFAULT_MY_TICKET_EVENTS_PER_PAGE;
    const tab = query.tab ?? 'upcoming';
    const now = Date.now();

    const qb = this.ticketRepo
      .createQueryBuilder('ticket')
      .leftJoin('ticket.event', 'event')
      .addSelect([
        'event.id',
        'event.title',
        'event.slug',
        'event.bannerUrl',
        'event.startTime',
        'event.endTime',
        'event.venueName',
        'event.address',
        'event.city',
      ])
      .leftJoin('ticket.ticketTier', 'ticketTier')
      .addSelect(['ticketTier.id', 'ticketTier.name'])
      .leftJoin('ticket.order', 'order')
      .addSelect(['order.id', 'order.orderCode'])
      .where('ticket.userId = :userId', { userId });

    if (query.search) {
      qb.andWhere(
        '(event.title LIKE :searchPattern OR event.venueName LIKE :searchPattern OR event.city LIKE :searchPattern OR ticket.ticketCode LIKE :searchPattern OR order.orderCode LIKE :searchPattern)',
        { searchPattern: toLikePattern(query.search) },
      );
    }

    const tickets = await qb.orderBy('ticket.createdAt', 'DESC').getMany();

    const groupMap = new Map<
      number,
      {
        eventId: number;
        event: Ticket['event'];
        totalTickets: number;
        validCount: number;
        usedCount: number;
        cancelledCount: number;
        tierCountMap: Map<string, number>;
      }
    >();

    for (const ticket of tickets) {
      let group = groupMap.get(ticket.eventId);
      if (!group) {
        group = {
          eventId: ticket.eventId,
          event: ticket.event,
          totalTickets: 0,
          validCount: 0,
          usedCount: 0,
          cancelledCount: 0,
          tierCountMap: new Map<string, number>(),
        };
        groupMap.set(ticket.eventId, group);
      }

      group.totalTickets += 1;
      if (ticket.status === TicketStatus.VALID) group.validCount += 1;
      else if (ticket.status === TicketStatus.USED) group.usedCount += 1;
      else group.cancelledCount += 1;

      const tierName =
        ticket.ticketTier?.name ?? `Vùng #${ticket.ticketTierId}`;
      group.tierCountMap.set(
        tierName,
        (group.tierCountMap.get(tierName) ?? 0) + 1,
      );
    }

    const allGroups = Array.from(groupMap.values()).filter((group) => {
      const eventEndMs = group.event?.endTime
        ? new Date(group.event.endTime).getTime()
        : null;
      const isEventEnded = eventEndMs !== null && eventEndMs < now;
      const isUpcoming = group.validCount > 0 && !isEventEnded;
      return tab === 'upcoming' ? isUpcoming : !isUpcoming;
    });

    const paged = paginateArray(allGroups, page, perPage);

    return {
      data: paged.data.map((group) => ({
        eventId: group.eventId,
        event: group.event,
        totalTickets: group.totalTickets,
        validCount: group.validCount,
        usedCount: group.usedCount,
        cancelledCount: group.cancelledCount,
        tierSummary: Array.from(group.tierCountMap.entries()).map(
          ([name, count]) => ({ name, count }),
        ),
      })),
      meta: paged.meta,
    };
  }
}
