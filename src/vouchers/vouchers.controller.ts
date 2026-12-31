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
import {
  CreateOrganizerVoucherDto,
  CreatePlatformVoucherDto,
} from './dto/create-voucher.dto.js';
import { GetAvailableVouchersQueryDto } from './dto/get-available-vouchers-query.dto.js';
import { GetVoucherCodesQueryDto } from './dto/get-voucher-codes-query.dto.js';
import { GetVouchersQueryDto } from './dto/get-vouchers-query.dto.js';
import { LockVoucherDto } from './dto/lock-voucher.dto.js';
import { PreviewVoucherDto } from './dto/preview-voucher.dto.js';
import { UpdateVoucherDto } from './dto/update-voucher.dto.js';
import { AdminVouchersService } from './services/admin-vouchers.service.js';
import { OrganizerVouchersService } from './services/organizer-vouchers.service.js';
import { VoucherRedemptionService } from './services/voucher-redemption.service.js';

@Controller('vouchers')
export class VouchersController {
  constructor(
    private readonly voucherRedemptionService: VoucherRedemptionService,
  ) {}

  @Public()
  @Get('available')
  getAvailableVouchers(@Query() query: GetAvailableVouchersQueryDto) {
    return this.voucherRedemptionService.getAvailableForEvent(query.eventId);
  }

  @Roles(UserRole.CUSTOMER, UserRole.ORGANIZER, UserRole.ADMIN)
  @Get('my-available')
  getMyAvailableVouchers(
    @CurrentUser() user: JwtPayload,
    @Query() query: GetAvailableVouchersQueryDto,
  ) {
    return this.voucherRedemptionService.getAvailableForEvent(
      query.eventId,
      user.sub,
    );
  }

  @Roles(UserRole.CUSTOMER, UserRole.ORGANIZER, UserRole.ADMIN)
  @Post('preview')
  previewVoucher(
    @CurrentUser() user: JwtPayload,
    @Body() dto: PreviewVoucherDto,
  ) {
    return this.voucherRedemptionService.preview(dto, user.sub);
  }
}

@Roles(UserRole.ORGANIZER)
@Controller('organizer/vouchers')
export class OrganizerVouchersController {
  constructor(
    private readonly organizerVouchersService: OrganizerVouchersService,
  ) {}

  @Get('events-summary')
  getOrganizerEventsSummary(@CurrentUser() user: JwtPayload) {
    return this.organizerVouchersService.getEventsSummary(user.sub);
  }

  @Get()
  getOrganizerVouchers(
    @CurrentUser() user: JwtPayload,
    @Query() query: GetVouchersQueryDto,
  ) {
    return this.organizerVouchersService.getAll(user.sub, query);
  }

  @Get(':id')
  getOrganizerVoucherById(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.organizerVouchersService.getById(user.sub, id);
  }

  @Get(':id/codes')
  getOrganizerVoucherCodes(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
    @Query() query: GetVoucherCodesQueryDto,
  ) {
    return this.organizerVouchersService.getCodes(user.sub, id, query);
  }

  @Post()
  createOrganizerVoucher(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateOrganizerVoucherDto,
  ) {
    return this.organizerVouchersService.create(user.sub, dto);
  }

  @Patch(':id')
  updateOrganizerVoucher(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateVoucherDto,
  ) {
    return this.organizerVouchersService.update(user.sub, id, dto);
  }

  @Patch(':id/toggle-status')
  toggleOrganizerVoucherStatus(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.organizerVouchersService.toggleStatus(user.sub, id);
  }
}

@Roles(UserRole.ADMIN)
@Controller('admin/vouchers')
export class AdminVouchersController {
  constructor(private readonly adminVouchersService: AdminVouchersService) {}

  @Get()
  getAdminVouchers(@Query() query: GetVouchersQueryDto) {
    return this.adminVouchersService.getAll(query);
  }

  @Get(':id')
  getAdminVoucherById(@Param('id', ParseIntPipe) id: number) {
    return this.adminVouchersService.getById(id);
  }

  @Get(':id/codes')
  getAdminVoucherCodes(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: GetVoucherCodesQueryDto,
  ) {
    return this.adminVouchersService.getCodes(id, query);
  }

  @Post()
  createPlatformVoucher(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreatePlatformVoucherDto,
  ) {
    return this.adminVouchersService.createPlatform(user.sub, dto);
  }

  @Patch(':id')
  updatePlatformVoucher(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateVoucherDto,
  ) {
    return this.adminVouchersService.updatePlatform(id, dto);
  }

  @Patch(':id/approve')
  approveVoucherByAdmin(@Param('id', ParseIntPipe) id: number) {
    return this.adminVouchersService.approve(id);
  }

  @Patch(':id/reject')
  rejectVoucherByAdmin(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: LockVoucherDto,
  ) {
    return this.adminVouchersService.reject(user.sub, id, dto);
  }

  @Patch(':id/lock')
  lockVoucherByAdmin(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: LockVoucherDto,
  ) {
    return this.adminVouchersService.lock(user.sub, id, dto);
  }

  @Patch(':id/unlock')
  unlockVoucherByAdmin(@Param('id', ParseIntPipe) id: number) {
    return this.adminVouchersService.unlock(id);
  }
}
