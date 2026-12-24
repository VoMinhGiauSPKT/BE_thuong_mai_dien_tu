import { Global, Module } from '@nestjs/common';
import { OrderHoldService } from './order-hold.service.js';
import { RedisService } from './redis.service.js';

@Global()
@Module({
  providers: [RedisService, OrderHoldService],
  exports: [RedisService, OrderHoldService],
})
export class RedisModule {}
