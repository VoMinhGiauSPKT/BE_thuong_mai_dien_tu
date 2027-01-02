import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Public } from '../common/decorators/public.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface.js';
import { CreateBannerBookingDto } from './dto/create-banner-booking.dto.js';
import { GetBannerBookingsQueryDto } from './dto/get-banner-bookings-query.dto.js';
import { ReviewBannerBookingDto } from './dto/review-banner-booking.dto.js';
import { BannersService } from './services/banners.service.js';

@Controller('banners')
export class BannersController {
  constructor(private readonly bannersService: BannersService) {}

  @Public()
  @Get('active')
  getActiveHomeBanners() {
    return this.bannersService.getActiveHomeBanners();
  }

  @Roles(UserRole.ORGANIZER, UserRole.ADMIN)
  @Get('slots')
  getSlots() {
    return this.bannersService.getSlotsWithAvailability();
  }
}

@Controller('organizer/banners')
export class OrganizerBannersController {
  constructor(private readonly bannersService: BannersService) {}

  @Roles(UserRole.ORGANIZER)
  @Get()
  getMyBookings(
    @CurrentUser() user: JwtPayload,
    @Query() query: GetBannerBookingsQueryDto,
  ) {
    return this.bannersService.getOrganizerBookings(user.sub, query);
  }

  @Roles(UserRole.ORGANIZER)
  @Post()
  createBooking(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateBannerBookingDto,
  ) {
    return this.bannersService.createBooking(user.sub, dto);
  }

  @Roles(UserRole.ORGANIZER)
  @Get(':id')
  getBookingDetail(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.bannersService.getOrganizerBookingDetail(user.sub, id);
  }

  @Roles(UserRole.ORGANIZER)
  @Patch(':id/cancel')
  cancelBooking(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.bannersService.cancelBooking(user.sub, id);
  }
}

@Controller('admin/banners')
export class AdminBannersController {
  constructor(private readonly bannersService: BannersService) {}

  @Roles(UserRole.ADMIN)
  @Get('summary')
  getSummary() {
    return this.bannersService.getAdminSummary();
  }

  @Roles(UserRole.ADMIN)
  @Get()
  getBookings(@Query() query: GetBannerBookingsQueryDto) {
    return this.bannersService.getAdminBookings(query);
  }

  @Roles(UserRole.ADMIN)
  @Get(':id')
  getBookingDetail(@Param('id', ParseIntPipe) id: number) {
    return this.bannersService.getAdminBookingDetail(id);
  }

  @Roles(UserRole.ADMIN)
  @Patch(':id/review')
  reviewBooking(
    @CurrentUser() admin: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReviewBannerBookingDto,
  ) {
    return this.bannersService.reviewBooking(admin.sub, id, dto);
  }
}
