import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { UserRole } from '../../common/enums/user-role.enum.js';
import { toLikePattern } from '../../common/utils/query.util.js';
import { Event } from '../../events/entities/event.entity.js';
import { Order } from '../../orders/entities/order.entity.js';
import { User } from '../../users/entities/user.entity.js';
import { StaffReport } from '../entities/staff-report.entity.js';
import { STAFF_REPORT_ELIGIBLE_EVENT_STATUSES } from '../staff-reports.constants.js';

@Injectable()
export class StaffReportsSupportService {
  constructor(
    @InjectRepository(StaffReport)
    private readonly reportRepo: Repository<StaffReport>,
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {}

  async resolveStaffOrganizerId(staffId: number): Promise<number> {
    const staff = await this.userRepo.findOne({
      where: { id: staffId, role: UserRole.STAFF },
      select: { id: true, parentOrganizerId: true, isActive: true },
    });

    if (!staff?.parentOrganizerId) {
      throw new ForbiddenException(
        'Tài khoản nhân viên chưa được gắn với Nhà tổ chức nào',
      );
    }

    return staff.parentOrganizerId;
  }

  /**
   * Đồng bộ với CheckInService: nhân viên được soát vé sự kiện nào
   * (thuộc Nhà tổ chức chủ quản và đang PUBLISHED) thì được báo cáo sự kiện đó.
   */
  async assertStaffCheckInEvent(
    organizerId: number,
    eventId: number,
  ): Promise<Event> {
    const event = await this.eventRepo.findOne({
      where: { id: eventId },
      select: {
        id: true,
        organizerId: true,
        title: true,
        slug: true,
        bannerUrl: true,
        startTime: true,
        endTime: true,
        venueName: true,
        city: true,
        status: true,
      },
    });

    if (!event) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }

    if (event.organizerId !== organizerId) {
      throw new ForbiddenException(
        'Bạn không có quyền truy cập báo cáo cho sự kiện này',
      );
    }

    if (
      !STAFF_REPORT_ELIGIBLE_EVENT_STATUSES.includes(
        event.status as (typeof STAFF_REPORT_ELIGIBLE_EVENT_STATUSES)[number],
      )
    ) {
      throw new BadRequestException(
        'Chỉ có thể tạo báo cáo cho các sự kiện đang mở soát vé (PUBLISHED)',
      );
    }

    return event;
  }

  async resolveValidatedOrders(
    orderIds: number[] | undefined,
    eventId: number,
  ): Promise<Order[]> {
    if (!orderIds || orderIds.length === 0) {
      return [];
    }

    const orders = await this.orderRepo.find({
      where: { id: In(orderIds), eventId },
      relations: { user: true },
      select: {
        id: true,
        eventId: true,
        orderCode: true,
        status: true,
        totalAmount: true,
        paidAt: true,
        user: {
          id: true,
          fullName: true,
        },
      },
    });

    if (orders.length !== orderIds.length) {
      throw new BadRequestException(
        'Có hóa đơn không tồn tại hoặc không thuộc sự kiện đã chọn',
      );
    }

    const byId = new Map(orders.map((order) => [order.id, order]));
    return orderIds
      .map((id) => byId.get(id))
      .filter((order): order is Order => Boolean(order));
  }

  createReportDetailQueryBuilder() {
    return this.reportRepo
      .createQueryBuilder('report')
      .leftJoinAndSelect('report.staff', 'staff')
      .leftJoinAndSelect('report.event', 'event')
      .leftJoinAndSelect('report.reportOrders', 'reportOrders')
      .leftJoinAndSelect('reportOrders.order', 'order')
      .leftJoinAndSelect('order.user', 'orderUser')
      .leftJoinAndSelect('report.handler', 'handler');
  }

  async findReportWithRelations(id: number): Promise<StaffReport> {
    const report = await this.createReportDetailQueryBuilder()
      .where('report.id = :id', { id })
      .getOne();

    if (!report) {
      throw new NotFoundException('Không tìm thấy báo cáo');
    }

    return report;
  }

  applySearchFilter(
    qb: ReturnType<StaffReportsSupportService['createReportDetailQueryBuilder']>,
    search: string,
    includeStaffName: boolean,
  ): void {
    const pattern = toLikePattern(search);
    const clauses = [
      'report.note LIKE :pattern',
      'event.title LIKE :pattern',
      'EXISTS (SELECT 1 FROM staff_report_orders sro WHERE sro.report_id = report.id AND sro.order_code_snapshot LIKE :pattern)',
    ];
    if (includeStaffName) {
      clauses.push('staff.fullName LIKE :pattern');
    }
    qb.andWhere(`(${clauses.join(' OR ')})`, { pattern });
  }
}
