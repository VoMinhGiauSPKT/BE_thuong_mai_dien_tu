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
import { CreateEventDto } from './dto/create-event.dto.js';
import { GetAdminEventsQueryDto } from './dto/get-admin-events-query.dto.js';
import { GetOrganizerEventsQueryDto } from './dto/get-organizer-events-query.dto.js';
import { GetPublicEventsQueryDto } from './dto/get-public-events-query.dto.js';
import { RejectEventDto } from './dto/reject-event.dto.js';
import { UpdateEventDto } from './dto/update-event.dto.js';
import { EventsService } from './events.service.js';

@Controller('events')
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Public()
  @Get()
  getPublicEvents(@Query() query: GetPublicEventsQueryDto) {
    return this.eventsService.getPublicEvents(query);
  }

  @Public()
  @Get(':slug')
  getPublicEventBySlug(@Param('slug') slug: string) {
    return this.eventsService.getPublicEventBySlug(slug);
  }
}

@Controller('organizer/events')
export class OrganizerEventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Roles(UserRole.ORGANIZER)
  @Post()
  createEvent(
    @CurrentUser() currentUser: JwtPayload,
    @Body() dto: CreateEventDto,
  ) {
    return this.eventsService.createEvent(currentUser.sub, dto);
  }

  @Roles(UserRole.ORGANIZER)
  @Get()
  getOrganizerEvents(
    @CurrentUser() currentUser: JwtPayload,
    @Query() query: GetOrganizerEventsQueryDto,
  ) {
    return this.eventsService.getOrganizerEvents(currentUser.sub, query);
  }

  @Roles(UserRole.ORGANIZER)
  @Get(':id')
  getOrganizerEventById(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    return this.eventsService.getOrganizerEventById(id, currentUser.sub);
  }

  @Roles(UserRole.ORGANIZER)
  @Patch(':id')
  updateEvent(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() currentUser: JwtPayload,
    @Body() dto: UpdateEventDto,
  ) {
    return this.eventsService.updateEvent(id, currentUser.sub, dto);
  }
}

@Controller('admin/events')
export class AdminEventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Roles(UserRole.ADMIN)
  @Get()
  getAdminEvents(@Query() query: GetAdminEventsQueryDto) {
    return this.eventsService.getAdminEvents(query);
  }

  @Roles(UserRole.ADMIN)
  @Get(':id')
  getAdminEventById(@Param('id', ParseIntPipe) id: number) {
    return this.eventsService.getAdminEventById(id);
  }

  @Roles(UserRole.ADMIN)
  @Patch(':id/approve')
  approveEvent(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    return this.eventsService.approveEvent(id, currentUser.sub);
  }

  @Roles(UserRole.ADMIN)
  @Patch(':id/reject')
  rejectEvent(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RejectEventDto,
  ) {
    return this.eventsService.rejectEvent(id, dto);
  }
}
