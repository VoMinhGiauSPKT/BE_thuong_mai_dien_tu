import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { EntityManager, Repository } from 'typeorm';
import type { Event } from '../events/entities/event.entity.js';
import { EventStatus } from '../events/enums/event-status.enum.js';
import type { OrderHoldService } from '../redis/order-hold.service.js';
import { UpdateSeatMapZonesDto } from './dto/update-seat-map-zones.dto.js';
import type { TicketTier } from './entities/ticket-tier.entity.js';
import { TicketTiersService } from './services/ticket-tiers.service.js';

function createService(
  eventRow: Partial<Event> | null,
  tiers: Partial<TicketTier>[],
) {
  const manager = {
    findOne: vi.fn().mockResolvedValue(eventRow),
    find: vi.fn().mockResolvedValue(tiers),
    save: vi.fn(async (_entity: unknown, payload: unknown) => payload),
    update: vi.fn().mockResolvedValue({ affected: 1 }),
  };

  const eventRepo = {
    manager: {
      transaction: vi.fn(async (cb: (m: EntityManager) => Promise<unknown>) =>
        cb(manager as unknown as EntityManager),
      ),
    },
  };

  const ticketTierRepo = {};
  const orderHoldService = {
    getHeldQuantities: vi.fn().mockResolvedValue(new Map<number, number>()),
  };

  const service = new TicketTiersService(
    ticketTierRepo as Repository<TicketTier>,
    eventRepo as unknown as Repository<Event>,
    orderHoldService as unknown as OrderHoldService,
  );

  return { service, manager };
}

describe('UpdateSeatMapZonesDto & TicketTiersService.updateSeatMapZones', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  it('validates polygon points within 0..100 and hex color', async () => {
    const valid = await pipe.transform(
      {
        zones: [
          {
            ticketTierId: 10,
            mapShape: {
              type: 'polygon',
              points: [
                [10, 20],
                [50, 20],
                [50, 60],
              ],
              color: '#0088ff',
            },
          },
        ],
      },
      { type: 'body', metatype: UpdateSeatMapZonesDto },
    );
    expect(valid.zones).toHaveLength(1);

    const validRectAndEllipse = await pipe.transform(
      {
        zones: [
          {
            ticketTierId: 10,
            mapShape: {
              type: 'rect',
              x: 5,
              y: 10,
              width: 30,
              height: 25,
              color: '#10b981',
            },
          },
          {
            ticketTierId: 11,
            mapShape: {
              type: 'ellipse',
              cx: 50,
              cy: 50,
              rx: 20,
              ry: 15,
              color: '#ec4899',
            },
          },
        ],
      },
      { type: 'body', metatype: UpdateSeatMapZonesDto },
    );
    expect(validRectAndEllipse.zones).toHaveLength(2);

    await expect(
      pipe.transform(
        {
          zones: [
            {
              ticketTierId: 10,
              mapShape: {
                type: 'rect',
                x: 80,
                y: 10,
                width: 30,
                height: 20,
                color: '#10b981',
              },
            },
          ],
        },
        { type: 'body', metatype: UpdateSeatMapZonesDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          zones: [
            {
              ticketTierId: 10,
              mapShape: {
                type: 'ellipse',
                cx: 50,
                cy: 50,
                rx: 0,
                ry: 15,
                color: '#ec4899',
              },
            },
          ],
        },
        { type: 'body', metatype: UpdateSeatMapZonesDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          zones: [
            {
              ticketTierId: 10,
              mapShape: {
                type: 'rect',
                x: 5,
                y: 10,
                width: 20,
                height: 20,
                color: '#10b981',
                extraField: true,
              },
            },
          ],
        },
        { type: 'body', metatype: UpdateSeatMapZonesDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          zones: [
            {
              ticketTierId: 10,
              mapShape: {
                type: 'polygon',
                points: [
                  [10, 20],
                  [120, 20],
                  [50, 60],
                ],
                color: '#0088ff',
              },
            },
          ],
        },
        { type: 'body', metatype: UpdateSeatMapZonesDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          zones: [
            {
              ticketTierId: 10,
              mapShape: {
                type: 'polygon',
                points: [
                  [10, 20],
                  [50, 20],
                ],
                color: '#0088ff',
              },
            },
          ],
        },
        { type: 'body', metatype: UpdateSeatMapZonesDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          zones: [
            {
              ticketTierId: 10,
              mapShape: {
                type: 'polygon',
                points: [
                  [10, 20],
                  [50, 20],
                  [50, 60],
                ],
                color: 'blue',
              },
            },
          ],
        },
        { type: 'body', metatype: UpdateSeatMapZonesDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('saves normalized polygon zones and triggers reapproval on REJECTED event', async () => {
    const tier = {
      id: 1,
      eventId: 5,
      name: 'VIP',
      price: 500000,
      totalQuantity: 100,
      soldQuantity: 0,
      mapShape: null,
    };
    const event = {
      id: 5,
      organizerId: 9,
      status: EventStatus.REJECTED,
      seatMapUrl: 'https://example.com/map.png',
    };
    const { service, manager } = createService(event, [tier]);

    const res = await service.updateSeatMapZones(5, 9, {
      zones: [
        {
          ticketTierId: 1,
          mapShape: {
            type: 'polygon',
            points: [
              [10.126, 20.444],
              [50.5, 20],
              [50, 60],
            ],
            color: '#ff7a3d',
          },
        },
      ],
    });

    expect(res.eventStatus).toBe(EventStatus.PENDING_APPROVAL);
    expect(res.ticketTiers[0].mapShape).toEqual({
      type: 'polygon',
      points: [
        [10.13, 20.44],
        [50.5, 20],
        [50, 60],
      ],
      color: '#FF7A3D',
    });
    expect(manager.save).toHaveBeenCalled();
  });

  it('rejects duplicate ticketTierId, foreign tiers, missing seatMapUrl, and PUBLISHED events', async () => {
    const baseEvent = {
      id: 5,
      organizerId: 9,
      status: EventStatus.PENDING_APPROVAL,
      seatMapUrl: 'https://example.com/map.png',
    };

    const dupCase = createService(baseEvent, [{ id: 1, eventId: 5 }]);
    await expect(
      dupCase.service.updateSeatMapZones(5, 9, {
        zones: [
          { ticketTierId: 1, mapShape: null },
          { ticketTierId: 1, mapShape: null },
        ],
      }),
    ).rejects.toThrow(BadRequestException);

    const foreignCase = createService(baseEvent, [{ id: 1, eventId: 5 }]);
    await expect(
      foreignCase.service.updateSeatMapZones(5, 9, {
        zones: [{ ticketTierId: 999, mapShape: null }],
      }),
    ).rejects.toThrow(BadRequestException);

    const noMapCase = createService(
      { ...baseEvent, seatMapUrl: null },
      [{ id: 1, eventId: 5 }],
    );
    await expect(
      noMapCase.service.updateSeatMapZones(5, 9, {
        zones: [
          {
            ticketTierId: 1,
            mapShape: {
              type: 'polygon',
              points: [
                [0, 0],
                [10, 0],
                [10, 10],
              ],
              color: '#0088FF',
            },
          },
        ],
      }),
    ).rejects.toThrow(BadRequestException);

    const pubCase = createService(
      { ...baseEvent, status: EventStatus.PUBLISHED },
      [{ id: 1, eventId: 5 }],
    );
    await expect(
      pubCase.service.updateSeatMapZones(5, 9, {
        zones: [{ ticketTierId: 1, mapShape: null }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('accepts multi-shape group zones and rejects nested/oversized groups', async () => {
    const validGroup = await pipe.transform(
      {
        zones: [
          {
            ticketTierId: 10,
            mapShape: {
              type: 'group',
              color: '#0088ff',
              shapes: [
                {
                  type: 'rect',
                  x: 5,
                  y: 10,
                  width: 20,
                  height: 15,
                  color: '#0088ff',
                },
                {
                  type: 'ellipse',
                  cx: 50,
                  cy: 50,
                  rx: 10,
                  ry: 8,
                  color: '#0088ff',
                },
                {
                  type: 'polygon',
                  points: [
                    [70, 10],
                    [90, 10],
                    [80, 30],
                  ],
                  color: '#0088ff',
                },
              ],
            },
          },
        ],
      },
      { type: 'body', metatype: UpdateSeatMapZonesDto },
    );
    expect(validGroup.zones).toHaveLength(1);

    await expect(
      pipe.transform(
        {
          zones: [
            {
              ticketTierId: 10,
              mapShape: {
                type: 'group',
                color: '#0088ff',
                shapes: [
                  {
                    type: 'group',
                    color: '#0088ff',
                    shapes: [],
                  },
                ],
              },
            },
          ],
        },
        { type: 'body', metatype: UpdateSeatMapZonesDto },
      ),
    ).rejects.toThrow(BadRequestException);

    const tooMany = Array.from({ length: 13 }, (_, idx) => ({
      type: 'rect',
      x: idx,
      y: 10,
      width: 5,
      height: 5,
      color: '#0088ff',
    }));
    await expect(
      pipe.transform(
        {
          zones: [
            {
              ticketTierId: 10,
              mapShape: {
                type: 'group',
                color: '#0088ff',
                shapes: tooMany,
              },
            },
          ],
        },
        { type: 'body', metatype: UpdateSeatMapZonesDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('clears mapShape on event tiers when deleting seatMapUrl', async () => {
    const event = {
      id: 5,
      organizerId: 9,
      status: EventStatus.PENDING_APPROVAL,
      seatMapUrl: 'https://example.com/map.png',
    };
    const { service, manager } = createService(event, []);

    const res = await service.updateSeatMap(5, 9, { seatMapUrl: null });
    expect(res.seatMapUrl).toBeNull();
    expect(manager.update).toHaveBeenCalledWith(
      expect.anything(),
      { eventId: 5 },
      { mapShape: null },
    );
  });
});
