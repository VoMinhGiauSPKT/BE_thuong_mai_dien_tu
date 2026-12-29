import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { vi } from 'vitest';
import { CreateEventDto } from '../events/dto/create-event.dto.js';
import { UpdateEventDto } from '../events/dto/update-event.dto.js';
import { TicketStatus } from './enums/ticket-status.enum.js';
import { resolveEventSupportHotline } from './tickets.serializer.js';
import { TicketsService } from './tickets.service.js';

function createTicketListQueryBuilderMock(rows: unknown[]) {
  return {
    leftJoin: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    getMany: vi.fn().mockResolvedValue(rows),
  };
}

describe('Event hotline & TicketsService.getMyTickets', () => {
  it('validates event hotline in CreateEventDto and UpdateEventDto', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    });

    const created = await pipe.transform(
      {
        categoryId: 1,
        title: 'Đêm nhạc Test Hotline',
        description: 'Mô tả sự kiện thử nghiệm hotline.',
        venueName: 'Nhà hát Hòa Bình',
        address: '240 Đường 3/2',
        city: 'TP. Hồ Chí Minh',
        hotline: '  1900 1234  ',
        startTime: '2027-01-10T18:00:00Z',
        endTime: '2027-01-10T22:00:00Z',
      },
      { type: 'body', metatype: CreateEventDto },
    );
    expect(created.hotline).toBe('1900 1234');

    const cleared = await pipe.transform(
      { hotline: '   ' },
      { type: 'body', metatype: UpdateEventDto },
    );
    expect(cleared.hotline).toBeNull();

    await expect(
      pipe.transform(
        { hotline: 'hotline-abc' },
        { type: 'body', metatype: UpdateEventDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        { hotline: '------' },
        { type: 'body', metatype: UpdateEventDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('resolves supportHotline cleanly with event.hotline priority and organizer.phone fallback', () => {
    expect(
      resolveEventSupportHotline({
        hotline: ' 1900 8888 ',
        organizer: { phone: '0901234567' },
      }),
    ).toBe('1900 8888');

    expect(
      resolveEventSupportHotline({
        hotline: null,
        organizer: { phone: ' 0901234567 ' },
      }),
    ).toBe('0901234567');

    expect(
      resolveEventSupportHotline({
        hotline: '   ',
        organizer: { phone: null },
      }),
    ).toBeNull();
  });

  it('serializes getMyTickets with supportHotline fallback and omits raw organizer PII', async () => {
    const qb = createTicketListQueryBuilderMock([
      {
        id: 10,
        orderId: 20,
        orderItemId: 30,
        eventId: 40,
        userId: 5,
        ticketTierId: 100,
        ticketCode: 'TCK-HOTLINE-1',
        status: TicketStatus.VALID,
        checkedInAt: null,
        createdAt: new Date('2026-12-20T10:00:00Z'),
        event: {
          id: 40,
          title: 'Concert With Event Hotline',
          slug: 'concert-with-hotline',
          bannerUrl: null,
          hotline: '1900 9999',
          startTime: new Date('2027-01-10T18:00:00Z'),
          endTime: new Date('2027-01-10T22:00:00Z'),
          venueName: 'SVĐ Phú Thọ',
          address: '1 Lữ Gia',
          city: 'TP. Hồ Chí Minh',
          organizer: {
            id: 7,
            organizationName: 'Sound Hub',
            phone: '0901112222',
            email: 'private@example.com',
          },
        },
        ticketTier: { id: 100, name: 'VIP', price: 500000 },
        order: {
          id: 20,
          orderCode: 'ORD-20',
          status: 'PAID',
          paidAt: new Date('2026-12-20T10:05:00Z'),
        },
      },
      {
        id: 11,
        orderId: 21,
        orderItemId: 31,
        eventId: 41,
        userId: 5,
        ticketTierId: 101,
        ticketCode: 'TCK-FALLBACK-1',
        status: TicketStatus.VALID,
        checkedInAt: null,
        createdAt: new Date('2026-12-20T10:00:00Z'),
        event: {
          id: 41,
          title: 'Concert Fallback Phone',
          slug: 'concert-fallback-phone',
          bannerUrl: null,
          hotline: null,
          startTime: new Date('2027-01-12T18:00:00Z'),
          endTime: new Date('2027-01-12T22:00:00Z'),
          venueName: 'Nhà hát Lớn',
          address: '1 Tràng Tiền',
          city: 'Hà Nội',
          organizer: {
            id: 7,
            organizationName: 'Sound Hub',
            phone: '0901112222',
          },
        },
        ticketTier: { id: 101, name: 'GA', price: 200000 },
        order: {
          id: 21,
          orderCode: 'ORD-21',
          status: 'PAID',
          paidAt: new Date('2026-12-20T10:05:00Z'),
        },
      },
    ]);

    const ticketRepo = {
      createQueryBuilder: vi.fn(() => qb),
    };

    const service = new TicketsService(
      {} as never,
      ticketRepo as never,
      {} as never,
      {} as never,
    );

    const res = await service.getMyTickets(5, 40);

    expect(qb.andWhere).toHaveBeenCalledWith('ticket.eventId = :eventId', {
      eventId: 40,
    });
    expect(res).toHaveLength(2);
    expect(res[0].event?.organizerName).toBe('Sound Hub');
    expect(res[0].event?.supportHotline).toBe('1900 9999');
    expect(res[0].event).not.toHaveProperty('organizer');
    expect(res[0].event).not.toHaveProperty('hotline');
    expect(res[1].event?.supportHotline).toBe('0901112222');
  });
});
