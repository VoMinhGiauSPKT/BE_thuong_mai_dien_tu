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
import { GetVouchersQueryDto } from './dto/get-vouchers-query.dto.js';
import { LockVoucherDto } from './dto/lock-voucher.dto.js';
import {
  GetAvailableVouchersQueryDto,
  GetVoucherCodesQueryDto,
  PreviewVoucherDto,
} from './dto/preview-voucher.dto.js';
import { UpdateVoucherDto } from './dto/update-voucher.dto.js';
import { VouchersService } from './vouchers.service.js';

@Controller()
export class VouchersController {
  constructor(private readonly vouchersService: VouchersService) {}

  // ==================== PUBLIC / CUSTOMER ====================

  @Public()
  @Get('vouchers/available')
  getAvailableVouchers(@Query() query: GetAvailableVouchersQueryDto) {
    return this.vouchersService.getAvailableVouchersForEvent(query.eventId);
  }

  @Roles(UserRole.CUSTOMER, UserRole.ORGANIZER, UserRole.ADMIN)
  @Get('vouchers/my-available')
  getMyAvailableVouchers(
    @CurrentUser() user: JwtPayload,
    @Query() query: GetAvailableVouchersQueryDto,
  ) {
    return this.vouchersService.getAvailableVouchersForEvent(
      query.eventId,
      user.sub,
    );
  }

  @Roles(UserRole.CUSTOMER, UserRole.ORGANIZER, UserRole.ADMIN)
  @Post('vouchers/preview')
  previewVoucher(
    @CurrentUser() user: JwtPayload,
    @Body() dto: PreviewVoucherDto,
  ) {
    return this.vouchersService.previewVoucher(dto, user.sub);
  }

  // ==================== ORGANIZER ====================

  @Roles(UserRole.ORGANIZER)
  @Get('organizer/vouchers/events-summary')
  getOrganizerEventsSummary(@CurrentUser() user: JwtPayload) {
    return this.vouchersService.getOrganizerEventsSummary(user.sub);
  }

  @Roles(UserRole.ORGANIZER)
  @Get('organizer/vouchers')
  getOrganizerVouchers(
    @CurrentUser() user: JwtPayload,
    @Query() query: GetVouchersQueryDto,
  ) {
    return this.vouchersService.getOrganizerVouchers(user.sub, query);
  }

  @Roles(UserRole.ORGANIZER)
  @Get('organizer/vouchers/:id')
  getOrganizerVoucherById(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.vouchersService.getOrganizerVoucherById(user.sub, id);
  }

  @Roles(UserRole.ORGANIZER)
  @Get('organizer/vouchers/:id/codes')
  getOrganizerVoucherCodes(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
    @Query() query: GetVoucherCodesQueryDto,
  ) {
    return this.vouchersService.getOrganizerVoucherCodes(user.sub, id, query);
  }

  @Roles(UserRole.ORGANIZER)
  @Post('organizer/vouchers')
  createOrganizerVoucher(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateOrganizerVoucherDto,
  ) {
    return this.vouchersService.createOrganizerVoucher(user.sub, dto);
  }

  @Roles(UserRole.ORGANIZER)
  @Patch('organizer/vouchers/:id')
  updateOrganizerVoucher(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateVoucherDto,
  ) {
    return this.vouchersService.updateOrganizerVoucher(user.sub, id, dto);
  }

  @Roles(UserRole.ORGANIZER)
  @Patch('organizer/vouchers/:id/toggle-status')
  toggleOrganizerVoucherStatus(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.vouchersService.toggleOrganizerVoucherStatus(user.sub, id);
  }

  // ==================== ADMIN ====================

  @Roles(UserRole.ADMIN)
  @Get('admin/vouchers')
  getAdminVouchers(@Query() query: GetVouchersQueryDto) {
    return this.vouchersService.getAdminVouchers(query);
  }

  @Roles(UserRole.ADMIN)
  @Get('admin/vouchers/:id')
  getAdminVoucherById(@Param('id', ParseIntPipe) id: number) {
    return this.vouchersService.getAdminVoucherById(id);
  }

  @Roles(UserRole.ADMIN)
  @Get('admin/vouchers/:id/codes')
  getAdminVoucherCodes(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: GetVoucherCodesQueryDto,
  ) {
    return this.vouchersService.getAdminVoucherCodes(id, query);
  }

  @Roles(UserRole.ADMIN)
  @Post('admin/vouchers')
  createPlatformVoucher(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreatePlatformVoucherDto,
  ) {
    return this.vouchersService.createPlatformVoucher(user.sub, dto);
  }

  @Roles(UserRole.ADMIN)
  @Patch('admin/vouchers/:id')
  updatePlatformVoucher(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateVoucherDto,
  ) {
    return this.vouchersService.updatePlatformVoucher(id, dto);
  }

  @Roles(UserRole.ADMIN)
  @Patch('admin/vouchers/:id/approve')
  approveVoucherByAdmin(@Param('id', ParseIntPipe) id: number) {
    return this.vouchersService.approveVoucherByAdmin(id);
  }

  @Roles(UserRole.ADMIN)
  @Patch('admin/vouchers/:id/reject')
  rejectVoucherByAdmin(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: LockVoucherDto,
  ) {
    return this.vouchersService.rejectVoucherByAdmin(user.sub, id, dto);
  }

  @Roles(UserRole.ADMIN)
  @Patch('admin/vouchers/:id/lock')
  lockVoucherByAdmin(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: LockVoucherDto,
  ) {
    return this.vouchersService.lockVoucherByAdmin(user.sub, id, dto);
  }

  @Roles(UserRole.ADMIN)
  @Patch('admin/vouchers/:id/unlock')
  unlockVoucherByAdmin(@Param('id', ParseIntPipe) id: number) {
    return this.vouchersService.unlockVoucherByAdmin(id);
  }
}
