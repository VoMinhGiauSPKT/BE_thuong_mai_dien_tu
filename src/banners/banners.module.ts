import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Event } from '../events/entities/event.entity.js';
import { MailModule } from '../mail/mail.module.js';
import {
  AdminBannersController,
  BannersController,
  OrganizerBannersController,
} from './banners.controller.js';
import { BannerBooking } from './entities/banner-booking.entity.js';
import { BannerSlot } from './entities/banner-slot.entity.js';
import { BannersService } from './services/banners.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([BannerSlot, BannerBooking, Event]),
    MailModule,
  ],
  controllers: [
    BannersController,
    OrganizerBannersController,
    AdminBannersController,
  ],
  providers: [BannersService],
  exports: [TypeOrmModule, BannersService],
})
export class BannersModule {}
