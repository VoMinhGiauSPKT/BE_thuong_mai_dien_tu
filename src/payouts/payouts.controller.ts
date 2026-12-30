import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface.js';
import { CreatePayoutDto } from './dto/create-payout.dto.js';
import { GetAdminPayoutsQueryDto } from './dto/get-admin-payouts-query.dto.js';
import { PayoutsService } from './payouts.service.js';

@Roles(UserRole.ADMIN)
@Controller('admin/payouts')
export class AdminPayoutsController {
  constructor(private readonly payoutsService: PayoutsService) {}

  @Get()
  getAdminPayouts(@Query() query: GetAdminPayoutsQueryDto) {
    return this.payoutsService.getAdminPayouts(query);
  }

  @Get(':eventId/history')
  getEventPayoutHistory(
    @Param('eventId', ParseIntPipe) eventId: number,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    return this.payoutsService.getEventPayoutHistory(
      eventId,
      currentUser.sub,
      currentUser.role,
    );
  }

  @Post(':eventId')
  createPayout(
    @Param('eventId', ParseIntPipe) eventId: number,
    @CurrentUser() currentUser: JwtPayload,
    @Body() dto: CreatePayoutDto,
  ) {
    return this.payoutsService.createPayout(eventId, currentUser.sub, dto);
  }
}

@Roles(UserRole.ORGANIZER)
@Controller('organizer/events')
export class OrganizerPayoutsController {
  constructor(private readonly payoutsService: PayoutsService) {}

  @Get(':eventId/payouts')
  getOrganizerEventPayouts(
    @Param('eventId', ParseIntPipe) eventId: number,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    return this.payoutsService.getEventPayoutHistory(
      eventId,
      currentUser.sub,
      currentUser.role,
    );
  }
}
