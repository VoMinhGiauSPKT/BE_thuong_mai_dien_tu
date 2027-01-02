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
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface.js';
import type { UploadedImageFile } from '../uploads/interfaces/uploaded-image-file.interface.js';
import {
  CLOUDINARY_STAFF_REPORT_FOLDER,
  MAX_IMAGE_FILE_SIZE,
} from '../uploads/uploads.constants.js';
import { UploadsService } from '../uploads/uploads.service.js';
import { CreateStaffReportDto } from './dto/create-staff-report.dto.js';
import { GetStaffReportsQueryDto } from './dto/get-staff-reports-query.dto.js';
import { HandleStaffReportDto } from './dto/handle-staff-report.dto.js';
import { SearchStaffReportOrdersQueryDto } from './dto/search-staff-report-orders-query.dto.js';
import { UpdateStaffReportDto } from './dto/update-staff-report.dto.js';
import { OrganizerStaffReportsService } from './services/organizer-staff-reports.service.js';
import { StaffReportsService } from './services/staff-reports.service.js';

@Roles(UserRole.STAFF)
@Controller('staff-reports')
export class StaffReportsController {
  constructor(
    private readonly staffReportsService: StaffReportsService,
    private readonly uploadsService: UploadsService,
  ) {}

  @Post('upload-image')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMAGE_FILE_SIZE },
    }),
  )
  uploadImage(@UploadedFile() file?: UploadedImageFile) {
    return this.uploadsService.uploadImage(
      file,
      CLOUDINARY_STAFF_REPORT_FOLDER,
    );
  }

  @Get('events')
  getStaffEvents(@CurrentUser() currentUser: JwtPayload) {
    return this.staffReportsService.getStaffEvents(currentUser.sub);
  }

  @Get('events/:eventId/tiers')
  getEventTiers(
    @CurrentUser() currentUser: JwtPayload,
    @Param('eventId', ParseIntPipe) eventId: number,
  ) {
    return this.staffReportsService.getEventTiersForStaff(
      currentUser.sub,
      eventId,
    );
  }

  @Get('events/:eventId/orders')
  searchOrdersForEvent(
    @CurrentUser() currentUser: JwtPayload,
    @Param('eventId', ParseIntPipe) eventId: number,
    @Query() query: SearchStaffReportOrdersQueryDto,
  ) {
    return this.staffReportsService.searchOrdersForStaffEvent(
      currentUser.sub,
      eventId,
      query,
    );
  }

  @Get('my')
  getMyReports(
    @CurrentUser() currentUser: JwtPayload,
    @Query() query: GetStaffReportsQueryDto,
  ) {
    return this.staffReportsService.getMyReports(currentUser.sub, query);
  }

  @Get('my/:id')
  getMyReportById(
    @CurrentUser() currentUser: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.staffReportsService.getMyReportById(currentUser.sub, id);
  }

  @Post()
  createReport(
    @CurrentUser() currentUser: JwtPayload,
    @Body() dto: CreateStaffReportDto,
  ) {
    return this.staffReportsService.createStaffReport(currentUser.sub, dto);
  }

  @Patch('my/:id')
  updateMyReport(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() currentUser: JwtPayload,
    @Body() dto: UpdateStaffReportDto,
  ) {
    return this.staffReportsService.updateMyReport(currentUser.sub, id, dto);
  }

  @Delete('my/:id')
  deleteMyReport(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    return this.staffReportsService.deleteMyReport(currentUser.sub, id);
  }
}

@Roles(UserRole.ORGANIZER)
@Controller('organizer/staff-reports')
export class OrganizerStaffReportsController {
  constructor(
    private readonly organizerReportsService: OrganizerStaffReportsService,
  ) {}

  @Get()
  getOrganizerReports(
    @CurrentUser() currentUser: JwtPayload,
    @Query() query: GetStaffReportsQueryDto,
  ) {
    return this.organizerReportsService.getOrganizerReports(
      currentUser.sub,
      query,
    );
  }

  @Get(':id')
  getOrganizerReportById(
    @CurrentUser() currentUser: JwtPayload,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.organizerReportsService.getOrganizerReportById(
      currentUser.sub,
      id,
    );
  }

  @Patch(':id/handle')
  handleReport(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() currentUser: JwtPayload,
    @Body() dto: HandleStaffReportDto,
  ) {
    return this.organizerReportsService.handleOrganizerReport(
      currentUser.sub,
      id,
      dto,
    );
  }
}
