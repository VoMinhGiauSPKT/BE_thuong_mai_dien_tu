import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { paginateQuery, toLikePattern } from '../../common/utils/query.util.js';
import { Event } from '../../events/entities/event.entity.js';
import { Order } from '../../orders/entities/order.entity.js';
import { TicketTier } from '../../tickets/entities/ticket-tier.entity.js';
import type { CreateStaffReportDto } from '../dto/create-staff-report.dto.js';
import type { GetStaffReportsQueryDto } from '../dto/get-staff-reports-query.dto.js';
import type { SearchStaffReportOrdersQueryDto } from '../dto/search-staff-report-orders-query.dto.js';
import type { UpdateStaffReportDto } from '../dto/update-staff-report.dto.js';
import { StaffReportOrder } from '../entities/staff-report-order.entity.js';
import { StaffReport } from '../entities/staff-report.entity.js';
import { StaffReportStatus } from '../enums/staff-report-status.enum.js';
import {
  STAFF_REPORT_ELIGIBLE_EVENT_STATUSES,
  STAFF_REPORT_ORDER_SEARCH_LIMIT,
  STAFF_REPORT_SORT_COLUMNS,
} from '../staff-reports.constants.js';
import { serializeStaffReport } from '../staff-reports.serializer.js';
import { StaffReportsSupportService } from './staff-reports-support.service.js';

@Injectable()
export class StaffReportsService {
  constructor(
    @InjectRepository(StaffReport)
    private readonly reportRepo: Repository<StaffReport>,
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    @InjectRepository(TicketTier)
    private readonly ticketTierRepo: Repository<TicketTier>,
    private readonly dataSource: DataSource,
    private readonly support: StaffReportsSupportService,
  ) {}

  async getStaffEvents(staffId: number) {
    const organizerId = await this.support.resolveStaffOrganizerId(staffId);
    return this.eventRepo.find({
      where: {
        organizerId,
        status: In([...STAFF_REPORT_ELIGIBLE_EVENT_STATUSES]),
      },
      select: {
        id: true,
        title: true,
        slug: true,
        bannerUrl: true,
        startTime: true,
        endTime: true,
        venueName: true,
        city: true,
        status: true,
      },
      order: { startTime: 'ASC', id: 'ASC' },
    });
  }

  async getEventTiersForStaff(staffId: number, eventId: number) {
    const organizerId = await this.support.resolveStaffOrganizerId(staffId);
    await this.support.assertStaffCheckInEvent(organizerId, eventId);

    return this.ticketTierRepo.find({
      where: { eventId },
      select: { id: true, name: true, price: true },
      order: { id: 'ASC' },
    });
  }

  async searchOrdersForStaffEvent(
    staffId: number,
    eventId: number,
    query: SearchStaffReportOrdersQueryDto,
  ) {
    const organizerId = await this.support.resolveStaffOrganizerId(staffId);
    await this.support.assertStaffCheckInEvent(organizerId, eventId);

    const qb = this.orderRepo
      .createQueryBuilder('order')
      .leftJoin('order.user', 'buyer')
      .addSelect(['buyer.id', 'buyer.fullName'])
      .leftJoinAndSelect('order.items', 'items')
      .where('order.eventId = :eventId', { eventId })
      .orderBy('order.createdAt', 'DESC')
      .take(STAFF_REPORT_ORDER_SEARCH_LIMIT);

    if (query.ticketTierId) {
      qb.andWhere(
        'EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = order.id AND oi.ticket_tier_id = :ticketTierId)',
        { ticketTierId: query.ticketTierId },
      );
    }

    if (query.search) {
      const pattern = toLikePattern(query.search);
      qb.andWhere(
        `(
          order.orderCode LIKE :pattern
          OR buyer.fullName LIKE :pattern
          OR EXISTS (SELECT 1 FROM order_items oi2 WHERE oi2.order_id = order.id AND oi2.tier_name LIKE :pattern)
          OR EXISTS (SELECT 1 FROM tickets tk WHERE tk.order_id = order.id AND tk.ticket_code LIKE :pattern)
        )`,
        { pattern },
      );
    }

    const [orders, totalOrders] = await Promise.all([
      qb.getMany(),
      this.orderRepo.count({ where: { eventId } }),
    ]);

    return {
      totalOrders,
      orders: orders.map((order) => ({
        id: order.id,
        orderCode: order.orderCode,
        status: order.status,
        totalAmount: order.totalAmount,
        paidAt: order.paidAt,
        buyerName: order.user?.fullName ?? null,
        tierNames: [
          ...new Set((order.items ?? []).map((item) => item.tierName)),
        ],
      })),
    };
  }

  async createStaffReport(staffId: number, dto: CreateStaffReportDto) {
    const organizerId = await this.support.resolveStaffOrganizerId(staffId);
    const event = await this.support.assertStaffCheckInEvent(
      organizerId,
      dto.eventId,
    );

    const orders = await this.support.resolveValidatedOrders(
      dto.orderIds,
      event.id,
    );
    const firstOrder = orders[0] ?? null;

    const savedId = await this.dataSource.transaction(async (manager) => {
      const created = manager.create(StaffReport, {
        organizerId,
        staffId,
        eventId: event.id,
        orderId: firstOrder?.id ?? null,
        orderCodeSnapshot: firstOrder?.orderCode ?? null,
        note: dto.note,
        imageUrl: dto.imageUrl ?? null,
        status: StaffReportStatus.OPEN,
        reportOrders: orders.map((order) =>
          manager.create(StaffReportOrder, {
            orderId: order.id,
            orderCodeSnapshot: order.orderCode,
          }),
        ),
      });

      const saved = await manager.save(StaffReport, created);
      return saved.id;
    });

    const full = await this.support.findReportWithRelations(savedId);

    return {
      message: 'Đã gửi báo cáo tới Nhà tổ chức',
      report: serializeStaffReport(full),
    };
  }

  async getMyReports(staffId: number, query: GetStaffReportsQueryDto) {
    const qb = this.support
      .createReportDetailQueryBuilder()
      .where('report.staffId = :staffId', { staffId });

    if (query.eventId) {
      qb.andWhere('report.eventId = :eventId', { eventId: query.eventId });
    }
    if (query.status) {
      qb.andWhere('report.status = :status', { status: query.status });
    }
    if (query.search) {
      this.support.applySearchFilter(qb, query.search, false);
    }

    const result = await paginateQuery(
      qb,
      query,
      STAFF_REPORT_SORT_COLUMNS,
      'report.createdAt',
      'DESC',
    );

    return {
      data: result.data.map(serializeStaffReport),
      meta: result.meta,
    };
  }

  async getMyReportById(staffId: number, id: number) {
    const report = await this.support.findReportWithRelations(id);
    if (report.staffId !== staffId) {
      throw new ForbiddenException('Bạn không có quyền xem báo cáo này');
    }
    return serializeStaffReport(report);
  }

  async updateMyReport(
    staffId: number,
    id: number,
    dto: UpdateStaffReportDto,
  ) {
    const report = await this.support.findReportWithRelations(id);
    if (report.staffId !== staffId) {
      throw new ForbiddenException('Bạn không có quyền sửa báo cáo này');
    }

    if (report.status !== StaffReportStatus.OPEN) {
      throw new ForbiddenException(
        'Không thể chỉnh sửa báo cáo khi Nhà tổ chức đã tiếp nhận hoặc xử lý xong',
      );
    }

    const nextOrders =
      dto.orderIds !== undefined
        ? await this.support.resolveValidatedOrders(
            dto.orderIds,
            report.eventId,
          )
        : undefined;

    await this.dataSource.transaction(async (manager) => {
      if (dto.note !== undefined) {
        report.note = dto.note;
      }
      if (dto.imageUrl !== undefined) {
        report.imageUrl = dto.imageUrl;
      }
      if (nextOrders !== undefined) {
        const firstOrder = nextOrders[0] ?? null;
        report.orderId = firstOrder?.id ?? null;
        report.orderCodeSnapshot = firstOrder?.orderCode ?? null;
        await manager.delete(StaffReportOrder, { reportId: report.id });
        if (nextOrders.length > 0) {
          const rows = nextOrders.map((order) =>
            manager.create(StaffReportOrder, {
              reportId: report.id,
              orderId: order.id,
              orderCodeSnapshot: order.orderCode,
            }),
          );
          await manager.save(StaffReportOrder, rows);
        }
      }
      await manager.update(
        StaffReport,
        { id: report.id },
        {
          note: report.note,
          imageUrl: report.imageUrl,
          orderId: report.orderId,
          orderCodeSnapshot: report.orderCodeSnapshot,
        },
      );
    });

    const updated = await this.support.findReportWithRelations(report.id);

    return {
      message: 'Đã cập nhật báo cáo',
      report: serializeStaffReport(updated),
    };
  }

  async deleteMyReport(staffId: number, id: number) {
    const report = await this.reportRepo.findOne({
      where: { id },
      select: { id: true, staffId: true, status: true },
    });

    if (!report) {
      throw new NotFoundException('Không tìm thấy báo cáo');
    }
    if (report.staffId !== staffId) {
      throw new ForbiddenException('Bạn không có quyền xóa báo cáo này');
    }
    if (report.status !== StaffReportStatus.OPEN) {
      throw new ForbiddenException(
        'Không thể xóa báo cáo khi Nhà tổ chức đã tiếp nhận hoặc xử lý xong',
      );
    }

    await this.reportRepo.delete({ id: report.id });
    return { message: 'Đã xóa báo cáo' };
  }
}
