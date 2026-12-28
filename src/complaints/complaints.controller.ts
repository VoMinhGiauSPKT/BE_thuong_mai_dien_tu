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
  CLOUDINARY_COMPLAINT_FOLDER,
  MAX_IMAGE_FILE_SIZE,
} from '../uploads/uploads.constants.js';
import { UploadsService } from '../uploads/uploads.service.js';
import { ComplaintsService } from './complaints.service.js';
import { AdminHandleComplaintDto } from './dto/admin-handle-complaint.dto.js';
import { CreateComplaintDto } from './dto/create-complaint.dto.js';
import { GetAdminComplaintsQueryDto } from './dto/get-admin-complaints-query.dto.js';
import { GetCustomerComplaintsQueryDto } from './dto/get-customer-complaints-query.dto.js';
import { GetOrganizerComplaintsQueryDto } from './dto/get-organizer-complaints-query.dto.js';
import { OrganizerReplyComplaintDto } from './dto/organizer-reply-complaint.dto.js';
import { UpdateComplaintDto } from './dto/update-complaint.dto.js';

@Controller('complaints')
export class MyComplaintsController {
  constructor(
    private readonly complaintsService: ComplaintsService,
    private readonly uploadsService: UploadsService,
  ) {}

  @Post('upload-image')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMAGE_FILE_SIZE },
    }),
  )
  uploadImage(@UploadedFile() file?: UploadedImageFile) {
    return this.uploadsService.uploadImage(file, CLOUDINARY_COMPLAINT_FOLDER);
  }

  @Get('my/events')
  getMyComplaintEvents(
    @CurrentUser() currentUser: JwtPayload,
    @Query() query: GetCustomerComplaintsQueryDto,
  ) {
    return this.complaintsService.getCustomerComplaintEvents(
      currentUser.sub,
      query,
    );
  }

  @Get('my/events/:eventId')
  getMyComplaintByEvent(
    @CurrentUser() currentUser: JwtPayload,
    @Param('eventId', ParseIntPipe) eventId: number,
  ) {
    return this.complaintsService.getCustomerComplaintByEvent(
      currentUser.sub,
      eventId,
    );
  }

  @Post()
  createComplaint(
    @CurrentUser() currentUser: JwtPayload,
    @Body() dto: CreateComplaintDto,
  ) {
    return this.complaintsService.createComplaint(currentUser.sub, dto);
  }

  @Patch(':id')
  updateMyComplaint(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() currentUser: JwtPayload,
    @Body() dto: UpdateComplaintDto,
  ) {
    return this.complaintsService.updateMyComplaint(id, currentUser.sub, dto);
  }

  @Delete(':id')
  deleteMyComplaint(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    return this.complaintsService.deleteMyComplaint(id, currentUser.sub);
  }
}

@Roles(UserRole.ORGANIZER)
@Controller('organizer/complaints')
export class OrganizerComplaintsController {
  constructor(private readonly complaintsService: ComplaintsService) {}

  @Get()
  getOrganizerComplaints(
    @CurrentUser() currentUser: JwtPayload,
    @Query() query: GetOrganizerComplaintsQueryDto,
  ) {
    return this.complaintsService.getOrganizerComplaints(
      currentUser.sub,
      query,
    );
  }

  @Patch(':id/reply')
  replyOrganizerComplaint(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() currentUser: JwtPayload,
    @Body() dto: OrganizerReplyComplaintDto,
  ) {
    return this.complaintsService.replyOrganizerComplaint(
      id,
      currentUser.sub,
      dto,
    );
  }
}

@Roles(UserRole.ADMIN)
@Controller('admin/complaints')
export class AdminComplaintsController {
  constructor(private readonly complaintsService: ComplaintsService) {}

  @Get()
  getAdminComplaints(@Query() query: GetAdminComplaintsQueryDto) {
    return this.complaintsService.getAdminComplaints(query);
  }

  @Get(':id')
  getAdminComplaintById(@Param('id', ParseIntPipe) id: number) {
    return this.complaintsService.getAdminComplaintById(id);
  }

  @Patch(':id/handle')
  handleComplaint(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() currentUser: JwtPayload,
    @Body() dto: AdminHandleComplaintDto,
  ) {
    return this.complaintsService.handleComplaint(id, currentUser.sub, dto);
  }
}
