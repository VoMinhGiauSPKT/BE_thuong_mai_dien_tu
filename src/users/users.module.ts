import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MailModule } from '../mail/mail.module.js';
import { User } from './entities/user.entity.js';
import {
  AdminUsersController,
  OrganizerStaffController,
  UsersController,
} from './users.controller.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([User]), MailModule],
  controllers: [
    UsersController,
    AdminUsersController,
    OrganizerStaffController,
  ],
  providers: [UsersService],
  exports: [TypeOrmModule],
})
export class UsersModule {}
