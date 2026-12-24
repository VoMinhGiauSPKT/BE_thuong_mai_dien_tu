import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { DashboardModule } from '../dashboard/dashboard.module.js';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

@Module({
  imports: [UsersModule, DashboardModule, JwtModule.register({ global: true })],
  controllers: [AuthController],
  providers: [AuthService],
})
export class AuthModule {}
