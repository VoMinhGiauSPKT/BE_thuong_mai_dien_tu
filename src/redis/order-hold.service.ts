import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  HOLD_TTL_BUFFER_MS,
  TIER_HOLD_QTY_KEY_PREFIX,
  TIER_HOLDS_KEY_PREFIX,
} from './redis.constants.js';
import { RedisService } from './redis.service.js';

export interface HoldReservationItem {
  ticketTierId: number;
  tierName: string;
  dbAvailable: number;
  quantity: number;
}

const CLEANUP_AND_SUM_LUA = `
local function cleanup_and_sum(zkey, hkey, now)
  local expired = redis.call('ZRANGEBYSCORE', zkey, '-inf', now)
  if #expired > 0 then
    redis.call('ZREMRANGEBYSCORE', zkey, '-inf', now)
    for _, code in ipairs(expired) do
      redis.call('HDEL', hkey, code)
    end
  end
  local vals = redis.call('HVALS', hkey)
  local held = 0
  for _, v in ipairs(vals) do
    held = held + (tonumber(v) or 0)
  end
  return held
end
`;

const RESERVE_HOLDS_LUA = `
${CLEANUP_AND_SUM_LUA}
local orderCode = ARGV[1]
local now = tonumber(ARGV[2])
local expireAt = tonumber(ARGV[3])
local count = tonumber(ARGV[4])
local ttlMs = math.max(${HOLD_TTL_BUFFER_MS}, (expireAt - now) + ${HOLD_TTL_BUFFER_MS})

for i = 1, count do
  local zkey = KEYS[(i - 1) * 2 + 1]
  local hkey = KEYS[(i - 1) * 2 + 2]
  local baseIdx = 4 + (i - 1) * 3
  local tierId = tonumber(ARGV[baseIdx + 1])
  local dbAvailable = tonumber(ARGV[baseIdx + 2])
  local qty = tonumber(ARGV[baseIdx + 3])

  local held = cleanup_and_sum(zkey, hkey, now)
  local ownExisting = tonumber(redis.call('HGET', hkey, orderCode)) or 0
  local effectiveHeld = held - ownExisting
  local remaining = math.max(0, dbAvailable - effectiveHeld)

  if remaining < qty then
    return { 0, tierId, remaining }
  end
end

for i = 1, count do
  local zkey = KEYS[(i - 1) * 2 + 1]
  local hkey = KEYS[(i - 1) * 2 + 2]
  local baseIdx = 4 + (i - 1) * 3
  local qty = tonumber(ARGV[baseIdx + 3])

  redis.call('ZADD', zkey, expireAt, orderCode)
  redis.call('HSET', hkey, orderCode, qty)

  local curZttl = redis.call('PTTL', zkey)
  if curZttl < ttlMs then
    redis.call('PEXPIRE', zkey, ttlMs)
  end
  local curHttl = redis.call('PTTL', hkey)
  if curHttl < ttlMs then
    redis.call('PEXPIRE', hkey, ttlMs)
  end
end

return { 1 }
`;

const RELEASE_HOLDS_LUA = `
local orderCode = ARGV[1]
local count = #KEYS / 2
for i = 1, count do
  local zkey = KEYS[(i - 1) * 2 + 1]
  local hkey = KEYS[(i - 1) * 2 + 2]
  redis.call('ZREM', zkey, orderCode)
  redis.call('HDEL', hkey, orderCode)
end
return 1
`;

const GET_HELD_QUANTITIES_LUA = `
${CLEANUP_AND_SUM_LUA}
local now = tonumber(ARGV[1])
local count = #KEYS / 2
local result = {}
for i = 1, count do
  local zkey = KEYS[(i - 1) * 2 + 1]
  local hkey = KEYS[(i - 1) * 2 + 2]
  result[i] = cleanup_and_sum(zkey, hkey, now)
end
return result
`;

@Injectable()
export class OrderHoldService {
  private readonly logger = new Logger(OrderHoldService.name);

  constructor(private readonly redisService: RedisService) {}

  private buildTierKeys(tierIds: number[]): string[] {
    const keys: string[] = [];
    for (const tierId of tierIds) {
      keys.push(
        `${TIER_HOLDS_KEY_PREFIX}${tierId}`,
        `${TIER_HOLD_QTY_KEY_PREFIX}${tierId}`,
      );
    }
    return keys;
  }

  private formatError(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  async reserveHolds(
    orderCode: string,
    items: HoldReservationItem[],
    expireAtMs: number,
  ): Promise<void> {
    if (items.length === 0) return;

    const client = this.redisService.getClient();
    if (!client) return;

    const keys = this.buildTierKeys(items.map((item) => item.ticketTierId));
    const args: Array<string | number> = [
      orderCode,
      Date.now(),
      expireAtMs,
      items.length,
    ];
    for (const item of items) {
      args.push(item.ticketTierId, item.dbAvailable, item.quantity);
    }

    let rawResult: unknown;
    try {
      rawResult = await client.eval(
        RESERVE_HOLDS_LUA,
        keys.length,
        ...keys,
        ...args,
      );
    } catch (error) {
      this.logger.error(
        `Failed to reserve holds in Redis for ${orderCode}: ${this.formatError(error)}`,
      );
      throw new ServiceUnavailableException(
        'Hệ thống giữ vé tạm thời bận, vui lòng thử lại',
      );
    }

    if (Array.isArray(rawResult) && Number(rawResult[0]) === 0) {
      const failedTierId = Number(rawResult[1]);
      const remaining = Number(rawResult[2] ?? 0);
      const failedItem = items.find(
        (item) => item.ticketTierId === failedTierId,
      );
      const tierLabel = failedItem?.tierName ?? `#${failedTierId}`;
      throw new BadRequestException(
        `Vùng vé "${tierLabel}" chỉ còn ${remaining} vé, không đủ số lượng yêu cầu`,
      );
    }
  }

  async releaseHolds(orderCode: string, tierIds: number[]): Promise<void> {
    if (!orderCode || tierIds.length === 0) return;

    const client = this.redisService.getClient();
    if (!client) return;

    const uniqueTierIds = [...new Set(tierIds)];
    const keys = this.buildTierKeys(uniqueTierIds);

    try {
      await client.eval(RELEASE_HOLDS_LUA, keys.length, ...keys, orderCode);
    } catch (error) {
      this.logger.warn(
        `Failed to release holds in Redis for ${orderCode}: ${this.formatError(error)}`,
      );
    }
  }

  async getHeldQuantities(tierIds: number[]): Promise<Map<number, number>> {
    const heldMap = new Map<number, number>();
    if (tierIds.length === 0) return heldMap;

    const uniqueTierIds = [...new Set(tierIds)];
    const client = this.redisService.getClient();
    if (!client) return heldMap;

    const keys = this.buildTierKeys(uniqueTierIds);

    try {
      const raw = await client.eval(
        GET_HELD_QUANTITIES_LUA,
        keys.length,
        ...keys,
        Date.now(),
      );
      if (Array.isArray(raw)) {
        uniqueTierIds.forEach((tierId, idx) => {
          heldMap.set(tierId, Number(raw[idx] ?? 0));
        });
      }
    } catch (error) {
      this.logger.warn(
        `Failed to read held quantities from Redis: ${this.formatError(error)}`,
      );
    }

    return heldMap;
  }
}
