import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface.js';
import {
  GetAdminDashboardQueryDto,
  GetOrganizerDashboardQueryDto,
} from './dto/get-dashboard-query.dto.js';
import { GetSecurityLogsQueryDto } from './dto/get-security-logs-query.dto.js';
import { SecurityLogService } from './security-log.service.js';
import { AdminDashboardService } from './services/admin-dashboard.service.js';
import { OrganizerDashboardService } from './services/organizer-dashboard.service.js';
import { SystemMetricsService } from './system-metrics.service.js';

@Roles(UserRole.ADMIN)
@Controller('admin/dashboard')
export class AdminDashboardController {
  constructor(
    private readonly adminDashboardService: AdminDashboardService,
    private readonly securityLogService: SecurityLogService,
    private readonly metricsService: SystemMetricsService,
  ) {}

  @Get('overview')
  getAdminOverview(@Query() query: GetAdminDashboardQueryDto) {
    return this.adminDashboardService.getOverview(query);
  }

  @Get('system-health')
  getSystemHealth() {
    return this.metricsService.getHealthSummary();
  }

  @Get('security-logs')
  getSecurityLogs(@Query() query: GetSecurityLogsQueryDto) {
    return this.securityLogService.getLogs(query);
  }
}

@Roles(UserRole.ORGANIZER)
@Controller('organizer/dashboard')
export class OrganizerDashboardController {
  constructor(
    private readonly organizerDashboardService: OrganizerDashboardService,
  ) {}

  @Get('overview')
  getOrganizerOverview(
    @CurrentUser() currentUser: JwtPayload,
    @Query() query: GetOrganizerDashboardQueryDto,
  ) {
    return this.organizerDashboardService.getOverview(currentUser.sub, query);
  }
}
