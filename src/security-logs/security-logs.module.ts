import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SecurityLog } from './entities/security-log.entity.js';
import { SecurityLogService } from './security-log.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([SecurityLog])],
  providers: [SecurityLogService],
  exports: [SecurityLogService, TypeOrmModule],
})
export class SecurityLogsModule {}
