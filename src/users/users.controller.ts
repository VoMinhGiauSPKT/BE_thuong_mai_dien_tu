import {
    Body,
    Controller,
    Param,
    ParseIntPipe,
    Patch,
    Post,
    Query,
    Get,
} from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface.js';
import { ApproveOrganizerDto } from './dto/approve-organizer.dto.js';
import { CreateStaffDto } from './dto/create-staff.dto.js';
import { GetUsersQueryDto } from './dto/get-users-query.dto.js';
import { RequestOrganizerDto } from './dto/request-organizer.dto.js';
import { UpdateUserStatusDto } from './dto/update-user-status.dto.js';
import { UsersService } from './users.service.js';

@Controller('users')
export class UsersController {
    constructor(private readonly usersService: UsersService) { }

    // API 3: CUSTOMER gửi đơn xin làm Organizer
    @Roles(UserRole.CUSTOMER)
    @Post('request-organizer')
    requestOrganizer(
        @CurrentUser() currentUser: JwtPayload,
        @Body() dto: RequestOrganizerDto,
    ) {
        return this.usersService.requestOrganizer(currentUser.sub, dto);
    }
}

@Controller('admin/users')
export class AdminUsersController {
    constructor(private readonly usersService: UsersService) { }

    @Roles(UserRole.ADMIN)
    @Get()
    getUsers(@Query() query: GetUsersQueryDto) {
        return this.usersService.getUsers(query);
    }

    @Roles(UserRole.ADMIN)
    @Get('organizer-requests')
    getOrganizerRequests() {
        return this.usersService.getOrganizerRequests();
    }

    @Roles(UserRole.ADMIN)
    @Get(':id')
    getUserById(@Param('id', ParseIntPipe) id: number) {
        return this.usersService.getUserById(id);
    }

    // API 4: ADMIN duyệt hoặc từ chối yêu cầu nâng cấp Organizer
    @Roles(UserRole.ADMIN)
    @Patch(':id/approve-organizer')
    approveOrganizer(
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: ApproveOrganizerDto,
    ) {
        return this.usersService.approveOrganizer(id, dto);
    }

    // ADMIN khóa hoặc mở khóa tài khoản người dùng
    @Roles(UserRole.ADMIN)
    @Patch(':id/status')
    updateUserStatus(
        @Param('id', ParseIntPipe) id: number,
        @CurrentUser() currentUser: JwtPayload,
        @Body() dto: UpdateUserStatusDto,
    ) {
        return this.usersService.updateUserStatus(id, currentUser.sub, dto);
    }
}

@Controller('organizer/staff')
export class OrganizerStaffController {
    constructor(private readonly usersService: UsersService) { }

    @Roles(UserRole.ORGANIZER)
    @Get()
    getMyStaff(
        @CurrentUser() currentUser: JwtPayload,
        @Query() query: GetUsersQueryDto,
    ) {
        return this.usersService.getStaffByOrganizer(currentUser.sub, query);
    }

    // API 5: ORGANIZER tạo tài khoản nhân viên STAFF
    @Roles(UserRole.ORGANIZER)
    @Post()
    createStaff(
        @CurrentUser() currentUser: JwtPayload,
        @Body() dto: CreateStaffDto,
    ) {
        return this.usersService.createStaff(currentUser.sub, dto);
    }

    @Roles(UserRole.ORGANIZER)
    @Patch(':id/status')
    updateStaffStatus(
        @Param('id', ParseIntPipe) id: number,
        @CurrentUser() currentUser: JwtPayload,
        @Body() dto: UpdateUserStatusDto,
    ) {
        return this.usersService.updateStaffStatus(id, currentUser.sub, dto);
    }
}

