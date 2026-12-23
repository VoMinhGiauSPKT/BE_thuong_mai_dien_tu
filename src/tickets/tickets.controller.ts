import {
  Body,
  Controller,
  Delete,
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
import { CreateTicketTierDto } from './dto/create-ticket-tier.dto.js';
import { GetMyTicketEventsQueryDto } from './dto/get-my-ticket-events-query.dto.js';
import { UpdateSeatMapDto } from './dto/update-seat-map.dto.js';
import { UpdateTicketTierDto } from './dto/update-ticket-tier.dto.js';
import { TicketsService } from './tickets.service.js';

@Controller('events')
export class PublicEventTicketsController {
  constructor(private readonly ticketsService: TicketsService) {}

  @Public()
  @Get(':slug/tickets')
  getPublicEventTickets(@Param('slug') slug: string) {
    return this.ticketsService.getPublicEventTickets(slug);
  }
}

@Controller('organizer')
export class OrganizerTicketsController {
  constructor(private readonly ticketsService: TicketsService) {}

  @Roles(UserRole.ORGANIZER)
  @Patch('events/:eventId/seat-map')
  updateSeatMap(
    @Param('eventId', ParseIntPipe) eventId: number,
    @CurrentUser() currentUser: JwtPayload,
    @Body() dto: UpdateSeatMapDto,
  ) {
    return this.ticketsService.updateSeatMap(eventId, currentUser.sub, dto);
  }

  @Roles(UserRole.ORGANIZER)
  @Post('events/:eventId/ticket-tiers')
  createTicketTier(
    @Param('eventId', ParseIntPipe) eventId: number,
    @CurrentUser() currentUser: JwtPayload,
    @Body() dto: CreateTicketTierDto,
  ) {
    return this.ticketsService.createTicketTier(eventId, currentUser.sub, dto);
  }

  @Roles(UserRole.ORGANIZER)
  @Get('events/:eventId/ticket-tiers')
  getOrganizerTicketTiers(
    @Param('eventId', ParseIntPipe) eventId: number,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    return this.ticketsService.getOrganizerTicketTiers(
      eventId,
      currentUser.sub,
    );
  }

  @Roles(UserRole.ORGANIZER)
  @Patch('ticket-tiers/:id')
  updateTicketTier(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() currentUser: JwtPayload,
    @Body() dto: UpdateTicketTierDto,
  ) {
    return this.ticketsService.updateTicketTier(id, currentUser.sub, dto);
  }

  @Roles(UserRole.ORGANIZER)
  @Delete('ticket-tiers/:id')
  deleteTicketTier(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    return this.ticketsService.deleteTicketTier(id, currentUser.sub);
  }
}

@Controller('admin/events')
export class AdminEventTicketsController {
  constructor(private readonly ticketsService: TicketsService) {}

  @Roles(UserRole.ADMIN)
  @Get(':eventId/tickets')
  getAdminEventTickets(@Param('eventId', ParseIntPipe) eventId: number) {
    return this.ticketsService.getAdminEventTickets(eventId);
  }
}

@Controller('tickets')
export class MyTicketsController {
  constructor(private readonly ticketsService: TicketsService) {}

  @Get('my-tickets/events')
  getMyTicketEvents(
    @CurrentUser() currentUser: JwtPayload,
    @Query() query: GetMyTicketEventsQueryDto,
  ) {
    return this.ticketsService.getMyTicketEvents(currentUser.sub, query);
  }

  @Get('my-tickets')
  getMyTickets(
    @CurrentUser() currentUser: JwtPayload,
    @Query('eventId', new ParseIntPipe({ optional: true })) eventId?: number,
  ) {
    return this.ticketsService.getMyTickets(currentUser.sub, eventId);
  }
}
