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
import { CheckInService } from './check-in.service.js';
import { GetCheckInEventsQueryDto } from './dto/get-check-in-events-query.dto.js';
import { ScanTicketDto } from './dto/scan-ticket.dto.js';

@Roles(UserRole.STAFF, UserRole.ORGANIZER, UserRole.ADMIN)
@Controller('check-in')
export class CheckInController {
  constructor(private readonly checkInService: CheckInService) {}

  @Get('events')
  getCheckInEvents(
    @CurrentUser() currentUser: JwtPayload,
    @Query() query: GetCheckInEventsQueryDto,
  ) {
    return this.checkInService.getCheckInEvents(currentUser, query);
  }

  @Get('events/:eventId/summary')
  getEventCheckInSummary(
    @Param('eventId', ParseIntPipe) eventId: number,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    return this.checkInService.getEventCheckInSummary(eventId, currentUser);
  }

  @Post('scan')
  scanTicket(
    @Body() dto: ScanTicketDto,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    return this.checkInService.scanTicket(dto, currentUser);
  }
}
