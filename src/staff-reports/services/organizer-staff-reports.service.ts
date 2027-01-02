import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserRole } from '../../common/enums/user-role.enum.js';
import { paginateQuery } from '../../common/utils/query.util.js';
import { User } from '../../users/entities/user.entity.js';
import type { GetStaffReportsQueryDto } from '../dto/get-staff-reports-query.dto.js';
import type { HandleStaffReportDto } from '../dto/handle-staff-report.dto.js';
import { StaffReport } from '../entities/staff-report.entity.js';
import { StaffReportStatus } from '../enums/staff-report-status.enum.js';
import { STAFF_REPORT_SORT_COLUMNS } from '../staff-reports.constants.js';
import { serializeStaffReport } from '../staff-reports.serializer.js';
import { StaffReportsSupportService } from './staff-reports-support.service.js';

@Injectable()
export class OrganizerStaffReportsService {
  constructor(
    @InjectRepository(StaffReport)
    private readonly reportRepo: Repository<StaffReport>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly support: StaffReportsSupportService,
  ) {}

  async getOrganizerReports(
    organizerId: number,
    query: GetStaffReportsQueryDto,
  ) {
    const qb = this.support
      .createReportDetailQueryBuilder()
      .where('report.organizerId = :organizerId', { organizerId });

    if (query.eventId) {
      qb.andWhere('report.eventId = :eventId', { eventId: query.eventId });
    }
    if (query.staffId) {
      qb.andWhere('report.staffId = :staffId', { staffId: query.staffId });
    }
    if (query.status) {
      qb.andWhere('report.status = :status', { status: query.status });
    }
    if (query.search) {
      this.support.applySearchFilter(qb, query.search, true);
    }

    const [result, summaryRows, staffList] = await Promise.all([
      paginateQuery(
        qb,
        query,
        STAFF_REPORT_SORT_COLUMNS,
        'report.createdAt',
        'DESC',
      ),
      this.reportRepo
        .createQueryBuilder('r')
        .select('r.status', 'status')
        .addSelect('COUNT(r.id)', 'cnt')
        .where('r.organizerId = :organizerId', { organizerId })
        .groupBy('r.status')
        .getRawMany<{ status: StaffReportStatus; cnt: string }>(),
      this.userRepo.find({
        where: { parentOrganizerId: organizerId, role: UserRole.STAFF },
        select: { id: true, fullName: true },
        order: { fullName: 'ASC' },
      }),
    ]);

    let openCount = 0;
    let inProgressCount = 0;
    let resolvedCount = 0;
    for (const row of summaryRows) {
      const count = Number(row.cnt) || 0;
      if (row.status === StaffReportStatus.OPEN) openCount = count;
      if (row.status === StaffReportStatus.IN_PROGRESS) inProgressCount = count;
      if (row.status === StaffReportStatus.RESOLVED) resolvedCount = count;
    }

    return {
      summary: {
        totalReports: openCount + inProgressCount + resolvedCount,
        openCount,
        inProgressCount,
        resolvedCount,
      },
      filterOptions: {
        staffList,
      },
      data: result.data.map(serializeStaffReport),
      meta: result.meta,
    };
  }

  async getOrganizerReportById(organizerId: number, id: number) {
    const report = await this.support.findReportWithRelations(id);
    if (report.organizerId !== organizerId) {
      throw new ForbiddenException('Bạn không có quyền xem báo cáo này');
    }
    return serializeStaffReport(report);
  }

  async handleOrganizerReport(
    organizerId: number,
    id: number,
    dto: HandleStaffReportDto,
  ) {
    const report = await this.support.findReportWithRelations(id);
    if (report.organizerId !== organizerId) {
      throw new ForbiddenException('Bạn không có quyền xử lý báo cáo này');
    }

    if (report.status === StaffReportStatus.RESOLVED) {
      throw new BadRequestException(
        'Báo cáo đã hoàn thành xử lý, không thể cập nhật lại',
      );
    }

    if (
      dto.status === StaffReportStatus.IN_PROGRESS &&
      report.status === StaffReportStatus.IN_PROGRESS &&
      dto.organizerNote === undefined
    ) {
      throw new BadRequestException('Báo cáo hiện đang ở trạng thái Đang xử lý');
    }

    report.status = dto.status;
    if (dto.organizerNote !== undefined) {
      report.organizerNote = dto.organizerNote;
    }
    report.handledBy = organizerId;
    report.handledAt = new Date();

    await this.reportRepo.save(report);
    const updated = await this.support.findReportWithRelations(report.id);

    return {
      message:
        dto.status === StaffReportStatus.RESOLVED
          ? 'Đã đánh dấu hoàn thành xử lý báo cáo'
          : 'Đã cập nhật trạng thái Đang xử lý cho báo cáo',
      report: serializeStaffReport(updated),
    };
  }
}
