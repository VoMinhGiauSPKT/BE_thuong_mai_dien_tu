import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { SecurityLogsModule } from '../security-logs/security-logs.module.js';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

@Module({
  imports: [
    UsersModule,
    SecurityLogsModule,
    JwtModule.register({ global: true }),
  ],
  controllers: [AuthController],
  providers: [AuthService],
})
export class AuthModule {}
