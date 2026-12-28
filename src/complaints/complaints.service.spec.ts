import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { vi } from 'vitest';
import { EventStatus } from '../events/enums/event-status.enum.js';
import { TicketStatus } from '../tickets/enums/ticket-status.enum.js';
import { ComplaintsService } from './complaints.service.js';
import { CreateComplaintDto } from './dto/create-complaint.dto.js';
import { ComplaintStatus } from './enums/complaint-status.enum.js';
import { ComplaintTarget } from './enums/complaint-target.enum.js';

function createTicketQueryBuilderMock(rows: unknown[]) {
  return {
    innerJoin: vi.fn().mockReturnThis(),
    leftJoin: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    getMany: vi.fn().mockResolvedValue(rows),
  };
}

function createComplaintQueryBuilderMock(
  result: { getOne?: unknown; getMany?: unknown[]; getManyAndCount?: [unknown[], number] } = {},
) {
  return {
    innerJoin: vi.fn().mockReturnThis(),
    leftJoin: vi.fn().mockReturnThis(),
    leftJoinAndSelect: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    take: vi.fn().mockReturnThis(),
    getOne: vi.fn().mockResolvedValue(result.getOne ?? null),
    getOneOrFail: vi.fn().mockResolvedValue(result.getOne ?? null),
    getMany: vi.fn().mockResolvedValue(result.getMany ?? []),
    getManyAndCount: vi
      .fn()
      .mockResolvedValue(result.getManyAndCount ?? [[], 0]),
  };
}

describe('ComplaintsService', () => {
  const makeEvent = (overrides: Record<string, unknown> = {}) => ({
    id: 10,
    categoryId: 2,
    organizerId: 99,
    title: 'Hanoi Night Run & Music Glow',
    slug: 'hanoi-night-run-music-glow',
    bannerUrl: 'https://example.com/banner.jpg',
    startTime: new Date('2026-12-01T19:00:00Z'),
    endTime: new Date('2026-12-01T22:00:00Z'),
    venueName: 'Công viên Thống Nhất',
    city: 'Hà Nội',
    status: EventStatus.PUBLISHED,
    category: {
      id: 2,
      name: 'Thể thao',
      slug: 'the-thao',
    },
    organizer: {
      id: 99,
      organizationName: 'RunHub Vietnam',
      fullName: 'BTC RunHub',
      email: 'org1@example.com',
    },
    ...overrides,
  });

  const makeUsedTicketRow = (overrides: Record<string, unknown> = {}) => ({
    id: 1,
    eventId: 10,
    userId: 5,
    ticketTierId: 101,
    status: TicketStatus.USED,
    checkedInAt: new Date('2026-12-01T19:10:00Z'),
    event: makeEvent(),
    ticketTier: { id: 101, name: '5KM Fun Run' },
    ...overrides,
  });

  it('validates DTO to forbid legacy rating/images fields and accepts 1 imageUrl', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    });

    const valid = await pipe.transform(
      {
        eventId: 10,
        target: ComplaintTarget.ORGANIZER,
        title: 'Âm thanh khu vực sân khấu bị rè',
        content: 'Hệ thống loa ở khu VIP bị ngắt quãng khoảng 15 phút đầu.',
        selectedTierIds: [101],
        imageUrl: 'https://res.cloudinary.com/demo/image/upload/proof.jpg',
      },
      { type: 'body', metatype: CreateComplaintDto },
    );

    expect(valid).toMatchObject({
      eventId: 10,
      target: ComplaintTarget.ORGANIZER,
      selectedTierIds: [101],
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/proof.jpg',
    });

    await expect(
      pipe.transform(
        {
          eventId: 10,
          target: 'BOTH',
          title: 'Sai đối tượng tiếp nhận',
          content: 'Nội dung hợp lệ ít nhất 10 ký tự.',
        },
        { type: 'body', metatype: CreateComplaintDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          eventId: 10,
          target: ComplaintTarget.ADMIN,
          title: 'Khiếu nại có thêm rating',
          content: 'Nội dung hợp lệ ít nhất 10 ký tự.',
          rating: 5,
        },
        { type: 'body', metatype: CreateComplaintDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          eventId: 10,
          target: ComplaintTarget.ADMIN,
          title: 'Khiếu nại gửi mảng nhiều ảnh',
          content: 'Nội dung hợp lệ ít nhất 10 ký tự.',
          images: ['https://example.com/1.jpg'],
        },
        { type: 'body', metatype: CreateComplaintDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('filters customer events by categoryId + search with pagination and attaches both ORGANIZER & ADMIN complaints', async () => {
    const eventA = makeEvent({ id: 10, title: 'Giải chạy A', categoryId: 2 });
    const eventB = makeEvent({ id: 20, title: 'Giải chạy B', categoryId: 2 });
    const ticketQb = createTicketQueryBuilderMock([
      makeUsedTicketRow({
        id: 1,
        eventId: 10,
        checkedInAt: new Date('2026-12-02T19:00:00Z'),
        event: eventA,
      }),
      makeUsedTicketRow({
        id: 2,
        eventId: 20,
        ticketTierId: 201,
        checkedInAt: new Date('2026-12-01T19:00:00Z'),
        event: eventB,
        ticketTier: { id: 201, name: 'VIP' },
      }),
    ]);

    const existingComplaint = {
      id: 7,
      userId: 5,
      eventId: 10,
      target: ComplaintTarget.ORGANIZER,
      title: 'Ghế ngồi khu A bị hư',
      content: 'Ghế số 12 lỏng ốc và bốc mùi ẩm mốc.',
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/water.jpg',
      status: ComplaintStatus.PENDING,
      organizerReply: null,
      organizerRepliedAt: null,
      adminReply: null,
      adminRepliedAt: null,
      handledAt: null,
      createdAt: new Date('2026-12-03T10:00:00Z'),
      updatedAt: new Date('2026-12-03T10:00:00Z'),
      event: eventA,
      complaintTicketTiers: [
        { id: 11, ticketTierId: 101, tierNameSnapshot: '5KM Fun Run' },
      ],
    };

    const adminComplaint = {
      ...existingComplaint,
      id: 8,
      target: ComplaintTarget.ADMIN,
      title: 'Yêu cầu kiểm tra hoàn phí',
      status: ComplaintStatus.RESOLVED,
      adminReply: 'Đã hỗ trợ xử lý.',
      adminRepliedAt: new Date('2026-12-04T10:00:00Z'),
    };

    const complaintRepo = {
      createQueryBuilder: vi.fn(() =>
        createComplaintQueryBuilderMock({
          getMany: [existingComplaint, adminComplaint],
        }),
      ),
    };
    const ticketRepo = {
      createQueryBuilder: vi.fn(() => ticketQb),
    };

    const service = new ComplaintsService(
      complaintRepo as never,
      {} as never,
      ticketRepo as never,
      {} as never,
    );

    const res = await service.getCustomerComplaintEvents(5, {
      page: 1,
      perPage: 1,
      categoryId: 2,
      search: 'Giải chạy',
    });

    expect(ticketQb.andWhere).toHaveBeenCalledWith(
      'event.categoryId = :categoryId',
      { categoryId: 2 },
    );
    expect(res.meta).toEqual({ total: 2, page: 1, perPage: 1, pageCount: 2 });
    expect(res.data).toHaveLength(1);
    expect(res.data[0].eventId).toBe(10);
    expect(res.data[0].hasOrganizerComplaint).toBe(true);
    expect(res.data[0].organizerComplaint?.attendedTiers).toEqual([
      { tierId: 101, tierName: '5KM Fun Run' },
    ]);
    expect(res.data[0].organizerComplaint?.canEdit).toBe(true);
    expect(res.data[0].hasAdminComplaint).toBe(true);
    expect(res.data[0].adminComplaint?.isLocked).toBe(true);
  });

  it('creates complaint per target channel and blocks invalid tiers / per-target duplicates / self-complaints', async () => {
    const event = makeEvent();
    const usedRows = [
      makeUsedTicketRow({
        id: 1,
        ticketTierId: 101,
        ticketTier: { id: 101, name: '5KM Fun Run' },
      }),
      makeUsedTicketRow({
        id: 2,
        ticketTierId: 102,
        ticketTier: { id: 102, name: '10KM Glow' },
      }),
    ];

    const manager = {
      create: vi.fn((_entity: unknown, payload: Record<string, unknown>) => ({
        id: 55,
        adminReply: null,
        adminRepliedAt: null,
        handledAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...payload,
      })),
      save: vi.fn(async (_entity: unknown, data: unknown) => {
        if (Array.isArray(data)) {
          return data.map((row, idx) => ({ id: idx + 1, ...row }));
        }
        return data;
      }),
    };

    const complaintRepo = {
      findOne: vi.fn().mockResolvedValue(null),
      manager: {
        transaction: vi.fn(async (cb: (m: typeof manager) => unknown) =>
          cb(manager),
        ),
      },
    };
    const ticketRepo = {
      createQueryBuilder: vi.fn(() => createTicketQueryBuilderMock(usedRows)),
    };
    const eventRepo = {
      findOne: vi.fn().mockResolvedValue(event),
    };

    const service = new ComplaintsService(
      complaintRepo as never,
      {} as never,
      ticketRepo as never,
      eventRepo as never,
    );

    const created = await service.createComplaint(5, {
      eventId: 10,
      target: ComplaintTarget.ORGANIZER,
      title: 'Ghế ngồi bị hư và bốc mùi',
      content: 'Ghế ở hàng đầu bị hỏng đệm và có mùi hôi khó chịu.',
      selectedTierIds: [101],
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/bib.jpg',
    });

    expect(created.complaint.target).toBe(ComplaintTarget.ORGANIZER);
    expect(created.complaint.status).toBe(ComplaintStatus.PENDING);
    expect(created.complaint.attendedTiers).toEqual([
      { tierId: 101, tierName: '5KM Fun Run' },
    ]);
    expect(created.complaint.attendedTierNames).toEqual(['5KM Fun Run']);
    expect(created.complaint.imageUrl).toBe(
      'https://res.cloudinary.com/demo/image/upload/bib.jpg',
    );

    await expect(
      service.createComplaint(5, {
        eventId: 10,
        target: ComplaintTarget.ADMIN,
        title: 'Sai hạng vé',
        content: 'Nội dung đủ 10 ký tự hợp lệ.',
        selectedTierIds: [999],
      }),
    ).rejects.toThrow(BadRequestException);

    // Self-complaint blocked
    eventRepo.findOne.mockResolvedValueOnce(makeEvent({ organizerId: 5 }));
    await expect(
      service.createComplaint(5, {
        eventId: 10,
        target: ComplaintTarget.ORGANIZER,
        title: 'Tự khiếu nại',
        content: 'Nội dung đủ 10 ký tự hợp lệ.',
      }),
    ).rejects.toThrow(ForbiddenException);

    // No USED ticket blocked
    eventRepo.findOne.mockResolvedValueOnce(makeEvent({ organizerId: 99 }));
    ticketRepo.createQueryBuilder.mockImplementationOnce(() =>
      createTicketQueryBuilderMock([]),
    );
    await expect(
      service.getCustomerComplaintByEvent(5, 10),
    ).rejects.toThrow(ForbiddenException);

    // Duplicate complaint on same target blocked (409)
    eventRepo.findOne.mockResolvedValueOnce(makeEvent({ organizerId: 99 }));
    complaintRepo.findOne.mockResolvedValueOnce({ id: 77 });
    await expect(
      service.createComplaint(5, {
        eventId: 10,
        target: ComplaintTarget.ORGANIZER,
        title: 'Khiếu nại lần 2',
        content: 'Nội dung đủ 10 ký tự hợp lệ.',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('clears imageUrl, updates tier snapshots, and locks edits/deletes when status !== PENDING', async () => {
    const event = makeEvent();
    const pendingComplaint = {
      id: 30,
      userId: 5,
      eventId: 10,
      title: 'Tiêu đề ban đầu',
      content: 'Nội dung ban đầu đủ dài.',
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/old.jpg',
      status: ComplaintStatus.PENDING,
      adminReply: null,
      adminRepliedAt: null,
      handledAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      event,
      complaintTicketTiers: [
        { id: 1, ticketTierId: 101, tierNameSnapshot: '5KM Fun Run' },
      ],
    };

    const manager = {
      delete: vi.fn().mockResolvedValue(undefined),
      create: vi.fn((_entity: unknown, payload: Record<string, unknown>) => ({
        id: 2,
        ...payload,
      })),
      save: vi.fn(async (_entity: unknown, data: unknown) => data),
    };

    const complaintRepo = {
      createQueryBuilder: vi.fn(() =>
        createComplaintQueryBuilderMock({ getOne: pendingComplaint }),
      ),
      findOne: vi.fn(),
      remove: vi.fn().mockResolvedValue(undefined),
      manager: {
        transaction: vi.fn(async (cb: (m: typeof manager) => unknown) =>
          cb(manager),
        ),
      },
    };
    const ticketRepo = {
      createQueryBuilder: vi.fn(() =>
        createTicketQueryBuilderMock([
          makeUsedTicketRow({
            id: 2,
            ticketTierId: 102,
            ticketTier: { id: 102, name: '10KM Glow (Đã đổi tên)' },
          }),
        ]),
      ),
    };

    const service = new ComplaintsService(
      complaintRepo as never,
      {} as never,
      ticketRepo as never,
      {} as never,
    );

    const updated = await service.updateMyComplaint(30, 5, {
      title: 'Tiêu đề đã sửa lại',
      imageUrl: null,
      selectedTierIds: [102],
    });
    expect(updated.complaint.imageUrl).toBeNull();
    expect(updated.complaint.attendedTiers).toEqual([
      { tierId: 102, tierName: '10KM Glow (Đã đổi tên)' },
    ]);

    // Locked when Admin moved to PROCESSING
    complaintRepo.createQueryBuilder.mockReturnValueOnce(
      createComplaintQueryBuilderMock({
        getOne: {
          ...pendingComplaint,
          status: ComplaintStatus.PROCESSING,
        },
      }),
    );
    await expect(
      service.updateMyComplaint(30, 5, { title: 'Sửa sau khi Admin tiếp nhận' }),
    ).rejects.toThrow(ForbiddenException);

    // Locked delete when Admin moved to RESOLVED
    complaintRepo.findOne.mockResolvedValueOnce({
      id: 30,
      userId: 5,
      status: ComplaintStatus.RESOLVED,
    });
    await expect(service.deleteMyComplaint(30, 5)).rejects.toThrow(
      ForbiddenException,
    );

    // Allows delete when PENDING
    complaintRepo.findOne.mockResolvedValueOnce({
      id: 30,
      userId: 5,
      status: ComplaintStatus.PENDING,
    });
    const deleted = await service.deleteMyComplaint(30, 5);
    expect(deleted.message).toContain('Đã xóa');
    expect(complaintRepo.remove).toHaveBeenCalledTimes(1);
  });

  it('isolates getOrganizerComplaints & replyOrganizerComplaint to ORGANIZER channel (2-state PENDING -> RESOLVED)', async () => {
    const ownedComplaint = {
      id: 50,
      eventId: 10,
      target: ComplaintTarget.ORGANIZER,
      title: 'Ghế VIP bị hư',
      content: 'Ghế lung lay và có mùi ẩm mốc.',
      imageUrl: null,
      status: ComplaintStatus.RESOLVED,
      organizerReply: 'BTC đã đổi ghế mới và vệ sinh lại khu VIP.',
      organizerRepliedAt: new Date('2026-12-04T09:00:00Z'),
      adminReply: null,
      adminRepliedAt: null,
      handledAt: new Date('2026-12-04T09:00:00Z'),
      createdAt: new Date(),
      updatedAt: new Date(),
      user: { id: 5, fullName: 'Nguyễn Văn A', email: 'secret@example.com' },
      event: makeEvent({ organizerId: 99, categoryId: 2 }),
      complaintTicketTiers: [
        { id: 1, ticketTierId: 101, tierNameSnapshot: '5KM Fun Run' },
      ],
    };

    const listQb = createComplaintQueryBuilderMock({
      getManyAndCount: [[ownedComplaint], 1],
    });

    const complaintRepo = {
      createQueryBuilder: vi.fn().mockReturnValueOnce(listQb),
      save: vi.fn(async (entity: Record<string, unknown>) => entity),
    };

    const service = new ComplaintsService(
      complaintRepo as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const res = await service.getOrganizerComplaints(99, {
      page: 1,
      perPage: 10,
      categoryId: 2,
      handlingStatus: 'resolved',
      search: 'VIP',
    });

    expect(listQb.where).toHaveBeenCalledWith(
      'event.organizerId = :organizerId',
      { organizerId: 99 },
    );
    expect(listQb.andWhere).toHaveBeenCalledWith(
      'complaint.target = :organizerTarget',
      { organizerTarget: ComplaintTarget.ORGANIZER },
    );
    expect(listQb.andWhere).toHaveBeenCalledWith(
      'event.categoryId = :categoryId',
      { categoryId: 2 },
    );
    expect(listQb.andWhere).toHaveBeenCalledWith(
      'complaint.status = :resolvedStatus',
      { resolvedStatus: ComplaintStatus.RESOLVED },
    );
    expect(res.data[0].target).toBe(ComplaintTarget.ORGANIZER);
    expect(res.data[0].organizerReply).toBe(
      'BTC đã đổi ghế mới và vệ sinh lại khu VIP.',
    );
    expect(res.data[0]).not.toHaveProperty('adminReply');
    expect(res.data[0].complainer).toEqual({
      id: 5,
      fullName: 'Nguyễn Văn A',
    });
    expect(res.data[0].complainer).not.toHaveProperty('email');

    // Missing / ADMIN-channel complaint hidden as NotFound
    complaintRepo.createQueryBuilder.mockReturnValueOnce(
      createComplaintQueryBuilderMock({ getOne: null }),
    );
    await expect(
      service.replyOrganizerComplaint(999, 99, { reply: 'Phản hồi thử' }),
    ).rejects.toThrow(NotFoundException);

    // Foreign organizer forbidden
    complaintRepo.createQueryBuilder.mockReturnValueOnce(
      createComplaintQueryBuilderMock({
        getOne: {
          ...ownedComplaint,
          status: ComplaintStatus.PENDING,
          event: makeEvent({ organizerId: 123 }),
        },
      }),
    );
    await expect(
      service.replyOrganizerComplaint(50, 99, { reply: 'Phản hồi thử' }),
    ).rejects.toThrow(ForbiddenException);

    // Already RESOLVED cannot be edited again by Organizer
    complaintRepo.createQueryBuilder.mockReturnValueOnce(
      createComplaintQueryBuilderMock({
        getOne: {
          ...ownedComplaint,
          status: ComplaintStatus.RESOLVED,
        },
      }),
    );
    await expect(
      service.replyOrganizerComplaint(50, 99, { reply: 'Sửa lại phản hồi' }),
    ).rejects.toThrow(BadRequestException);

    // Valid Organizer reply transitions PENDING -> RESOLVED and hides PII
    const pendingOrgComplaint = {
      ...ownedComplaint,
      status: ComplaintStatus.PENDING,
      organizerReply: null,
      organizerRepliedAt: null,
    };
    complaintRepo.createQueryBuilder
      .mockReturnValueOnce(
        createComplaintQueryBuilderMock({ getOne: pendingOrgComplaint }),
      )
      .mockReturnValueOnce(
        createComplaintQueryBuilderMock({
          getOne: {
            ...pendingOrgComplaint,
            status: ComplaintStatus.RESOLVED,
            organizerReply: 'BTC đã hỗ trợ đổi ghế ngay tại sự kiện.',
            organizerRepliedAt: new Date(),
          },
        }),
      );

    const replied = await service.replyOrganizerComplaint(50, 99, {
      reply: 'BTC đã hỗ trợ đổi ghế ngay tại sự kiện.',
    });
    expect(replied.complaint.status).toBe(ComplaintStatus.RESOLVED);
    expect(replied.complaint.organizerReply).toBe(
      'BTC đã hỗ trợ đổi ghế ngay tại sự kiện.',
    );
    expect(replied.complaint.complainer).not.toHaveProperty('email');
  });

  it('validates Admin handleComplaint workflow for PROCESSING and RESOLVED', async () => {
    const ownedComplaint = {
      id: 50,
      eventId: 10,
      target: ComplaintTarget.ADMIN,
      title: 'Thiếu suất nước',
      content: 'Hết nước giữa chặng.',
      imageUrl: null,
      status: ComplaintStatus.PENDING,
      organizerReply: null,
      organizerRepliedAt: null,
      adminReply: null,
      adminRepliedAt: null,
      handledBy: null,
      handledAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      user: {
        id: 5,
        fullName: 'Nguyễn Văn A',
        email: 'user@example.com',
        phone: '0901234567',
      },
      handler: { id: 1, fullName: 'Admin One' },
      event: makeEvent({
        organizerId: 99,
        organizer: {
          id: 99,
          organizationName: 'RunHub Vietnam',
          fullName: 'BTC RunHub',
          email: 'org1@example.com',
          phone: '0987654321',
        },
      }),
      complaintTicketTiers: [
        { id: 1, ticketTierId: 101, tierNameSnapshot: '5KM Fun Run' },
      ],
    };

    const complaintRepo = {
      createQueryBuilder: vi.fn(),
      findOne: vi.fn().mockResolvedValue({ ...ownedComplaint }),
      save: vi.fn(async (entity: Record<string, unknown>) => entity),
    };

    const service = new ComplaintsService(
      complaintRepo as never,
      {} as never,
      {} as never,
      {} as never,
    );

    // Admin RESOLVED requires non-empty adminReply
    complaintRepo.findOne.mockResolvedValueOnce({ ...ownedComplaint });
    await expect(
      service.handleComplaint(50, 1, {
        status: ComplaintStatus.RESOLVED,
        adminReply: null,
      }),
    ).rejects.toThrow(BadRequestException);

    // Admin missing complaint returns 404
    complaintRepo.findOne.mockResolvedValueOnce(null);
    await expect(
      service.handleComplaint(999, 1, {
        status: ComplaintStatus.PROCESSING,
      }),
    ).rejects.toThrow(NotFoundException);

    // Admin saves PROCESSING intake note -> preserves intakeReply when RESOLVED later
    const processingCopy = { ...ownedComplaint };
    complaintRepo.findOne.mockResolvedValueOnce(processingCopy);
    complaintRepo.createQueryBuilder.mockReturnValueOnce(
      createComplaintQueryBuilderMock({
        getOne: {
          ...ownedComplaint,
          status: ComplaintStatus.PROCESSING,
          intakeReply: 'Đã tiếp nhận và đang trao đổi BTC.',
          intakeRepliedAt: new Date(),
          adminReply: 'Đã tiếp nhận và đang trao đổi BTC.',
          adminRepliedAt: new Date(),
          handledBy: 1,
          handledAt: new Date(),
        },
      }),
    );
    const processingRes = await service.handleComplaint(50, 1, {
      status: ComplaintStatus.PROCESSING,
      adminReply: 'Đã tiếp nhận và đang trao đổi BTC.',
    });
    expect(processingRes.complaint.intakeReply).toBe(
      'Đã tiếp nhận và đang trao đổi BTC.',
    );

    // Repeated PROCESSING on an already processed/processing complaint throws 400
    complaintRepo.findOne.mockResolvedValueOnce({
      ...ownedComplaint,
      status: ComplaintStatus.PROCESSING,
    });
    await expect(
      service.handleComplaint(50, 1, {
        status: ComplaintStatus.PROCESSING,
        adminReply: 'Tiếp nhận lần 2',
      }),
    ).rejects.toThrow(BadRequestException);

    // Admin resolves complaint cleanly while preserving intakeReply & allows editing afterward
    complaintRepo.findOne.mockResolvedValueOnce({
      ...ownedComplaint,
      status: ComplaintStatus.PROCESSING,
      intakeReply: 'Đã tiếp nhận và đang trao đổi BTC.',
      intakeRepliedAt: new Date(),
    });
    complaintRepo.createQueryBuilder.mockReturnValueOnce(
      createComplaintQueryBuilderMock({
        getOne: {
          ...ownedComplaint,
          status: ComplaintStatus.RESOLVED,
          intakeReply: 'Đã tiếp nhận và đang trao đổi BTC.',
          intakeRepliedAt: new Date(),
          adminReply: 'Đã hoàn 780.000đ qua tài khoản.',
          handledBy: 1,
          handledAt: new Date(),
          adminRepliedAt: new Date(),
        },
      }),
    );
    const resolved = await service.handleComplaint(50, 1, {
      status: ComplaintStatus.RESOLVED,
      adminReply: 'Đã hoàn 780.000đ qua tài khoản.',
    });

    expect(resolved.complaint.status).toBe(ComplaintStatus.RESOLVED);
    expect(resolved.complaint.intakeReply).toBe(
      'Đã tiếp nhận và đang trao đổi BTC.',
    );
    expect(resolved.complaint.complainer?.email).toBe('user@example.com');
    expect(resolved.complaint.complainer?.phone).toBe('0901234567');
    expect(resolved.complaint.event?.organizer?.phone).toBe('0987654321');
    expect(resolved.complaint.handler?.fullName).toBe('Admin One');

    // Rejects any modification once complaint is RESOLVED (immutable after completion)
    complaintRepo.findOne.mockResolvedValueOnce({
      ...ownedComplaint,
      status: ComplaintStatus.RESOLVED,
      adminReply: 'Đã hoàn 780.000đ qua tài khoản.',
    });
    await expect(
      service.handleComplaint(50, 1, {
        status: ComplaintStatus.RESOLVED,
        adminReply: 'Sửa lại sau khi đã chốt.',
      }),
    ).rejects.toThrow(BadRequestException);

    // Admin getAdminComplaintById throws 404 when missing and returns detail when found
    complaintRepo.createQueryBuilder.mockReturnValueOnce(
      createComplaintQueryBuilderMock({ getOne: null }),
    );
    await expect(service.getAdminComplaintById(999)).rejects.toThrow(
      NotFoundException,
    );

    complaintRepo.createQueryBuilder.mockReturnValueOnce(
      createComplaintQueryBuilderMock({ getOne: ownedComplaint }),
    );
    const detail = await service.getAdminComplaintById(50);
    expect(detail.id).toBe(50);
    expect(detail.event?.organizer?.email).toBe('org1@example.com');
    expect(detail.complainer?.phone).toBe('0901234567');

    // Admin getAdminComplaints returns summary counts alongside paginated list
    const adminListQb = createComplaintQueryBuilderMock({
      getManyAndCount: [[ownedComplaint], 1],
    });
    const adminSummaryQb = {
      where: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      setParameters: vi.fn().mockReturnThis(),
      getRawOne: vi.fn().mockResolvedValue({
        totalComplaints: '5',
        pendingCount: '2',
        processingCount: '1',
        resolvedCount: '2',
      }),
    };
    complaintRepo.createQueryBuilder
      .mockReturnValueOnce(adminListQb)
      .mockReturnValueOnce(adminSummaryQb);

    const adminListRes = await service.getAdminComplaints({
      page: 1,
      perPage: 10,
    });
    expect(adminListQb.where).toHaveBeenCalledWith(
      'complaint.target = :adminTarget',
      { adminTarget: ComplaintTarget.ADMIN },
    );
    expect(adminSummaryQb.where).toHaveBeenCalledWith(
      'complaint.target = :adminTarget',
      { adminTarget: ComplaintTarget.ADMIN },
    );
    expect(adminListRes.summary).toEqual({
      totalComplaints: 5,
      pendingCount: 2,
      processingCount: 1,
      resolvedCount: 2,
    });
    expect(adminListRes.data).toHaveLength(1);
  });
});
