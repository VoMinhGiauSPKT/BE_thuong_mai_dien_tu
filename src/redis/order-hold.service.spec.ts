import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { vi } from 'vitest';
import { OrderHoldService } from './order-hold.service.js';
import type { RedisService } from './redis.service.js';

describe('OrderHoldService', () => {
  const makeService = (evalMock: ReturnType<typeof vi.fn> | null) => {
    const redisService = {
      getClient: vi.fn(() => (evalMock ? { eval: evalMock } : null)),
    } as unknown as RedisService;

    return new OrderHoldService(redisService);
  };

  it('skips Redis calls cleanly when Redis is not configured', async () => {
    const service = makeService(null);

    await expect(
      service.reserveHolds(
        'ORD-1',
        [{ ticketTierId: 1, tierName: 'VIP', dbAvailable: 10, quantity: 2 }],
        Date.now() + 60_000,
      ),
    ).resolves.toBeUndefined();

    await expect(service.releaseHolds('ORD-1', [1])).resolves.toBeUndefined();

    const held = await service.getHeldQuantities([1]);
    expect(held.size).toBe(0);
  });

  it('throws BadRequestException when Lua script rejects due to insufficient remaining tickets', async () => {
    const evalMock = vi.fn().mockResolvedValue([0, 10, 1]);
    const service = makeService(evalMock);

    await expect(
      service.reserveHolds(
        'ORD-B',
        [{ ticketTierId: 10, tierName: 'VIP', dbAvailable: 100, quantity: 2 }],
        Date.now() + 60_000,
      ),
    ).rejects.toThrow(
      new BadRequestException(
        'Vùng vé "VIP" chỉ còn 1 vé, không đủ số lượng yêu cầu',
      ),
    );
  });

  it('throws ServiceUnavailableException if Redis eval fails during reserveHolds', async () => {
    const evalMock = vi.fn().mockRejectedValue(new Error('ETIMEDOUT'));
    const service = makeService(evalMock);

    await expect(
      service.reserveHolds(
        'ORD-A',
        [{ ticketTierId: 10, tierName: 'VIP', dbAvailable: 100, quantity: 2 }],
        Date.now() + 60_000,
      ),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('deduplicates tier IDs on releaseHolds and parses getHeldQuantities', async () => {
    const evalMock = vi
      .fn()
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce([99, 3]);
    const service = makeService(evalMock);

    await service.releaseHolds('ORD-A', [10, 10, 11]);
    expect(evalMock).toHaveBeenNthCalledWith(
      1,
      expect.any(String),
      4,
      'tier:holds:10',
      'tier:hold_qty:10',
      'tier:holds:11',
      'tier:hold_qty:11',
      'ORD-A',
    );

    const held = await service.getHeldQuantities([10, 11, 10]);
    expect(held.get(10)).toBe(99);
    expect(held.get(11)).toBe(3);
  });
});
