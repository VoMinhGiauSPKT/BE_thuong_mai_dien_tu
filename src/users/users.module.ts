import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from './user.entity.js';
import {
    AdminUsersController,
    OrganizerStaffController,
    UsersController,
} from './users.controller.js';
import { UsersService } from './users.service.js';

@Module({
    imports: [TypeOrmModule.forFeature([User])],
    controllers: [
        UsersController,
        AdminUsersController,
        OrganizerStaffController,
    ],
    providers: [UsersService],
    exports: [TypeOrmModule, UsersService],
})
export class UsersModule { }