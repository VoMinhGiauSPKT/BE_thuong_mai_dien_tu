import {
    Body,
    Controller,
    Param,
    ParseIntPipe,
    Patch,
    Post,
    Get,
} from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface.js';
import { ApproveOrganizerDto } from './dto/approve-organizer.dto.js';
import { CreateStaffDto } from './dto/create-staff.dto.js';
import { RequestOrganizerDto } from './dto/request-organizer.dto.js';
import { UserRole } from './user.entity.js';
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
    @Get('organizer-requests')
    getOrganizerRequests() {
        return this.usersService.getOrganizerRequests();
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
}

@Controller('organizer/staff')
export class OrganizerStaffController {
    constructor(private readonly usersService: UsersService) { }

    @Roles(UserRole.ORGANIZER)
    @Get()
    getMyStaff(@CurrentUser() currentUser: JwtPayload) {
        return this.usersService.getStaffByOrganizer(currentUser.sub);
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
}

