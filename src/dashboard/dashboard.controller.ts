import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface.js';
import { DashboardService } from './dashboard.service.js';
import {
  GetAdminDashboardQueryDto,
  GetOrganizerDashboardQueryDto,
} from './dto/get-dashboard-query.dto.js';
import { GetSecurityLogsQueryDto } from './dto/get-security-logs-query.dto.js';
import { SecurityLogService } from './security-log.service.js';

@Roles(UserRole.ADMIN)
@Controller('admin/dashboard')
export class AdminDashboardController {
  constructor(
    private readonly dashboardService: DashboardService,
    private readonly securityLogService: SecurityLogService,
  ) {}

  @Get('overview')
  getAdminOverview(@Query() query: GetAdminDashboardQueryDto) {
    return this.dashboardService.getAdminOverview(query);
  }

  @Get('system-health')
  getSystemHealth() {
    return this.dashboardService.getSystemHealth();
  }

  @Get('security-logs')
  getSecurityLogs(@Query() query: GetSecurityLogsQueryDto) {
    return this.securityLogService.getLogs(query);
  }
}

@Roles(UserRole.ORGANIZER)
@Controller('organizer/dashboard')
export class OrganizerDashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('overview')
  getOrganizerOverview(
    @CurrentUser() currentUser: JwtPayload,
    @Query() query: GetOrganizerDashboardQueryDto,
  ) {
    return this.dashboardService.getOrganizerOverview(currentUser.sub, query);
  }
}
