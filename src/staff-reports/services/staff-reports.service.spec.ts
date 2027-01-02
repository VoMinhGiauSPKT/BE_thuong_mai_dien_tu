import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventStatus } from '../../events/enums/event-status.enum.js';
import { StaffReportOrder } from '../entities/staff-report-order.entity.js';
import { StaffReport } from '../entities/staff-report.entity.js';
import { StaffReportStatus } from '../enums/staff-report-status.enum.js';
import { OrganizerStaffReportsService } from './organizer-staff-reports.service.js';
import { StaffReportsSupportService } from './staff-reports-support.service.js';
import { StaffReportsService } from './staff-reports.service.js';

function createQueryBuilderMock(singleResult: unknown = null) {
  return {
    leftJoinAndSelect: vi.fn().mockReturnThis(),
    leftJoin: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    groupBy: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    take: vi.fn().mockReturnThis(),
    getOne: vi.fn().mockResolvedValue(singleResult),
    getMany: vi.fn().mockResolvedValue([]),
    getManyAndCount: vi.fn().mockResolvedValue([[], 0]),
    getRawMany: vi.fn().mockResolvedValue([]),
    alias: 'report',
  };
}

describe('StaffReports services', () => {
  const reportRepo = {
    save: vi.fn(),
    findOne: vi.fn(),
    delete: vi.fn(),
    createQueryBuilder: vi.fn(),
  };
  const eventRepo = { findOne: vi.fn(), find: vi.fn() };
  const orderRepo = {
    find: vi.fn(),
    count: vi.fn(),
    createQueryBuilder: vi.fn(),
  };
  const ticketTierRepo = { find: vi.fn() };
  const userRepo = { findOne: vi.fn(), find: vi.fn() };
  const manager = {
    create: vi.fn((_cls: unknown, data: object) => ({ ...data })),
    save: vi.fn(async (_cls: unknown, entity: Record<string, unknown>) => ({
      ...entity,
      id: entity.id ?? 1,
    })),
    delete: vi.fn().mockResolvedValue({}),
    update: vi.fn().mockResolvedValue({}),
  };
  const dataSource = {
    transaction: vi.fn(async (cb: (m: typeof manager) => Promise<unknown>) =>
      cb(manager),
    ),
  };

  let staffService: StaffReportsService;
  let organizerService: OrganizerStaffReportsService;

  beforeEach(() => {
    vi.clearAllMocks();
    const support = new StaffReportsSupportService(
      reportRepo as never,
      eventRepo as never,
      orderRepo as never,
      userRepo as never,
    );
    staffService = new StaffReportsService(
      reportRepo as never,
      eventRepo as never,
      orderRepo as never,
      ticketTierRepo as never,
      dataSource as never,
      support,
    );
    organizerService = new OrganizerStaffReportsService(
      reportRepo as never,
      userRepo as never,
      support,
    );
  });

  it('creates a report with multiple orders for a PUBLISHED event of the staff parent organizer', async () => {
    userRepo.findOne.mockResolvedValue({
      id: 21,
      parentOrganizerId: 10,
      isActive: true,
    });
    eventRepo.findOne.mockResolvedValue({
      id: 300,
      organizerId: 10,
      title: 'Workshop A',
      slug: 'workshop-a',
      bannerUrl: null,
      startTime: new Date('2027-01-10T10:00:00Z'),
      endTime: new Date('2027-01-10T12:00:00Z'),
      venueName: 'Hội trường',
      city: 'TP.HCM',
      status: EventStatus.PUBLISHED,
    });
    orderRepo.find.mockResolvedValue([
      {
        id: 501,
        eventId: 300,
        orderCode: 'ORD-001',
        status: 'PAID',
        totalAmount: 250000,
        paidAt: new Date(),
        user: { id: 99, fullName: 'Nguyễn Văn A' },
      },
      {
        id: 502,
        eventId: 300,
        orderCode: 'ORD-002',
        status: 'PENDING',
        totalAmount: 500000,
        paidAt: null,
        user: { id: 100, fullName: 'Trần Thị B' },
      },
    ]);

    const savedReport = {
      id: 1,
      organizerId: 10,
      staffId: 21,
      eventId: 300,
      note: '2 hóa đơn cần kiểm tra',
      imageUrl: null,
      status: StaffReportStatus.OPEN,
      organizerNote: null,
      handledBy: null,
      handledAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      reportOrders: [
        {
          orderId: 501,
          orderCodeSnapshot: 'ORD-001',
          order: { orderCode: 'ORD-001', status: 'PAID', totalAmount: 250000, paidAt: null, user: { fullName: 'Nguyễn Văn A' } },
        },
        {
          orderId: 502,
          orderCodeSnapshot: 'ORD-002',
          order: { orderCode: 'ORD-002', status: 'PENDING', totalAmount: 500000, paidAt: null, user: { fullName: 'Trần Thị B' } },
        },
      ],
    } as unknown as StaffReport;

    reportRepo.createQueryBuilder.mockReturnValue(
      createQueryBuilderMock(savedReport),
    );

    const res = await staffService.createStaffReport(21, {
      eventId: 300,
      orderIds: [501, 502],
      note: '2 hóa đơn cần kiểm tra',
    });

    expect(manager.create).toHaveBeenCalledWith(
      StaffReportOrder,
      expect.objectContaining({ orderId: 501, orderCodeSnapshot: 'ORD-001' }),
    );
    expect(manager.create).toHaveBeenCalledWith(
      StaffReportOrder,
      expect.objectContaining({ orderId: 502, orderCodeSnapshot: 'ORD-002' }),
    );
    expect(res.report.orderCodes).toEqual(['ORD-001', 'ORD-002']);
    expect(res.report.orders).toHaveLength(2);
  });

  it('rejects COMPLETED events so report access matches check-in events', async () => {
    userRepo.findOne.mockResolvedValue({
      id: 21,
      parentOrganizerId: 10,
      isActive: true,
    });
    eventRepo.findOne.mockResolvedValue({
      id: 300,
      organizerId: 10,
      status: EventStatus.COMPLETED,
    });

    await expect(
      staffService.createStaffReport(21, {
        eventId: 300,
        note: 'Thử gửi báo cáo sự kiện đã kết thúc',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('blocks staff from reporting an event belonging to another organizer', async () => {
    userRepo.findOne.mockResolvedValue({
      id: 21,
      parentOrganizerId: 10,
      isActive: true,
    });
    eventRepo.findOne.mockResolvedValue({
      id: 300,
      organizerId: 99,
      status: EventStatus.PUBLISHED,
    });

    await expect(
      staffService.createStaffReport(21, { eventId: 300, note: 'Khác BTC' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects if any attached order does not belong to the report event', async () => {
    userRepo.findOne.mockResolvedValue({
      id: 21,
      parentOrganizerId: 10,
      isActive: true,
    });
    eventRepo.findOne.mockResolvedValue({
      id: 300,
      organizerId: 10,
      status: EventStatus.PUBLISHED,
    });
    orderRepo.find.mockResolvedValue([
      { id: 501, eventId: 300, orderCode: 'ORD-001' },
    ]);

    await expect(
      staffService.createStaffReport(21, {
        eventId: 300,
        orderIds: [501, 999],
        note: 'Kèm 1 hóa đơn sai sự kiện',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('prevents modifying a RESOLVED report and saves organizerNote when resolving', async () => {
    const openReport = {
      id: 2,
      staffId: 21,
      organizerId: 10,
      eventId: 300,
      status: StaffReportStatus.OPEN,
      organizerNote: null,
      handledBy: null,
      handledAt: null,
      reportOrders: [],
    } as unknown as StaffReport;

    reportRepo.createQueryBuilder.mockReturnValue(
      createQueryBuilderMock(openReport),
    );
    reportRepo.save.mockImplementation(async (val) => val);

    const res = await organizerService.handleOrganizerReport(10, 2, {
      status: StaffReportStatus.RESOLVED,
      organizerNote: 'Đã xử lý xong 2 hóa đơn',
    });

    expect(res.report.status).toBe(StaffReportStatus.RESOLVED);

    reportRepo.createQueryBuilder.mockReturnValue(
      createQueryBuilderMock({
        id: 2,
        staffId: 21,
        organizerId: 10,
        eventId: 300,
        status: StaffReportStatus.RESOLVED,
        organizerNote: 'Đã xử lý xong 2 hóa đơn',
        handledBy: 10,
        handledAt: new Date(),
        reportOrders: [],
      }),
    );
    await expect(
      organizerService.handleOrganizerReport(10, 2, {
        status: StaffReportStatus.IN_PROGRESS,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
