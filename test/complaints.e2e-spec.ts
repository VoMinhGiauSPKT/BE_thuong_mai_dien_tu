import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, type TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource, In, type Repository } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { Category } from '../src/categories/entities/category.entity.js';
import { UserRole } from '../src/common/enums/user-role.enum.js';
import { EventComplaint } from '../src/complaints/entities/event-complaint.entity.js';
import { ComplaintStatus } from '../src/complaints/enums/complaint-status.enum.js';
import { Event } from '../src/events/entities/event.entity.js';
import { EventStatus } from '../src/events/enums/event-status.enum.js';
import { OrderItem } from '../src/orders/entities/order-item.entity.js';
import { OrderStatus } from '../src/orders/enums/order-status.enum.js';
import { TicketTier } from '../src/tickets/entities/ticket-tier.entity.js';
import { Ticket } from '../src/tickets/entities/ticket.entity.js';
import { TicketStatus } from '../src/tickets/enums/ticket-status.enum.js';
import { User } from '../src/users/entities/user.entity.js';
import { OrganizerStatus } from '../src/users/enums/organizer-status.enum.js';

interface TestResponseMeta {
  total: number;
  page: number;
  perPage: number;
  pageCount: number;
}

interface TestCustomerComplaint {
  id: number;
  status: ComplaintStatus;
  adminReply: string | null;
  imageUrl: string | null;
  attendedTiers: Array<{ tierId: number | null; tierName: string }>;
  attendedTierNames: string[];
  canEdit: boolean;
  canDelete: boolean;
  isLocked: boolean;
}

interface TestCustomerEventItem {
  eventId: number;
  event?: {
    id: number;
    categoryId: number;
    title: string;
  };
  usedTiers: Array<{ id: number; name: string; count: number }>;
  hasComplaint: boolean;
  complaint: TestCustomerComplaint | null;
}

describe('Complaints Customer-Admin workflow (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let complaintRepo: Repository<EventComplaint>;
  let categoryRepo: Repository<Category>;
  let userRepo: Repository<User>;
  let eventRepo: Repository<Event>;
  let tierRepo: Repository<TicketTier>;
  let orderItemRepo: Repository<OrderItem>;
  let ticketRepo: Repository<Ticket>;
  let jwtService: JwtService;
  let accessSecret: string;

  const createdComplaintIds: number[] = [];
  const createdTicketIds: number[] = [];
  const createdOrderIds: number[] = [];
  const createdTierIds: number[] = [];
  const createdEventIds: number[] = [];
  const createdUserIds: number[] = [];
  let createdCategoryId: number | null = null;

  let adminToken = '';
  let orgToken = '';
  let customer1Token = '';
  let customer2Token = '';

  let orgEmail = '';
  let customer1Email = '';
  let primaryEventId = 0;
  let secondaryEventId = 0;
  let noUsedEventId = 0;
  let primaryTier1Id = 0;
  let primaryTier2Id = 0;
  let unusedTierId = 0;
  let secondaryTierId = 0;

  const signToken = (user: User) =>
    jwtService.signAsync(
      {
        sub: user.id,
        email: user.email,
        role: user.role,
      },
      { secret: accessSecret, expiresIn: '15m' },
    );

  const insertOrderWithTicket = async (params: {
    orderCode: string;
    userId: number;
    eventId: number;
    tiers: Array<{ tier: TicketTier; status: TicketStatus }>;
  }) => {
    const insertResult: unknown = await dataSource.query(
      `INSERT INTO orders (order_code, user_id, event_id, total_amount, status, payment_method) VALUES (?, ?, ?, ?, ?, ?)`,
      [
        params.orderCode,
        params.userId,
        params.eventId,
        0,
        OrderStatus.PAID,
        'MOCK',
      ],
    );
    const orderId = Number(
      (insertResult as { insertId?: number | string }).insertId,
    );
    if (!Number.isInteger(orderId) || orderId <= 0) {
      throw new Error('Failed to create temporary E2E order');
    }
    createdOrderIds.push(orderId);

    for (const [idx, entry] of params.tiers.entries()) {
      const orderItem = await orderItemRepo.save(
        orderItemRepo.create({
          orderId,
          ticketTierId: entry.tier.id,
          tierName: entry.tier.name,
          unitPrice: 0,
          quantity: 1,
          subtotal: 0,
        }),
      );

      const ticket = await ticketRepo.save(
        ticketRepo.create({
          orderId,
          orderItemId: orderItem.id,
          eventId: params.eventId,
          userId: params.userId,
          ticketTierId: entry.tier.id,
          ticketCode: `${params.orderCode}-T${idx + 1}`,
          status: entry.status,
          checkedInAt:
            entry.status === TicketStatus.USED ? new Date() : null,
        }),
      );
      createdTicketIds.push(ticket.id);
    }
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    dataSource = moduleFixture.get(DataSource);
    complaintRepo = moduleFixture.get<Repository<EventComplaint>>(
      getRepositoryToken(EventComplaint),
    );
    categoryRepo = moduleFixture.get<Repository<Category>>(
      getRepositoryToken(Category),
    );
    userRepo = moduleFixture.get<Repository<User>>(getRepositoryToken(User));
    eventRepo = moduleFixture.get<Repository<Event>>(getRepositoryToken(Event));
    tierRepo = moduleFixture.get<Repository<TicketTier>>(
      getRepositoryToken(TicketTier),
    );
    orderItemRepo = moduleFixture.get<Repository<OrderItem>>(
      getRepositoryToken(OrderItem),
    );
    ticketRepo = moduleFixture.get<Repository<Ticket>>(
      getRepositoryToken(Ticket),
    );
    jwtService = moduleFixture.get<JwtService>(JwtService);
    const configService = moduleFixture.get<ConfigService>(ConfigService);
    accessSecret = configService.getOrThrow<string>('JWT_ACCESS_SECRET');

    const runTag = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    orgEmail = `e2e-org-${runTag}@example.com`;
    customer1Email = `e2e-cus1-${runTag}@example.com`;

    const category = await categoryRepo.save(
      categoryRepo.create({
        name: `E2E Category ${runTag}`,
        slug: `e2e-cat-${runTag}`,
        isActive: true,
      }),
    );
    createdCategoryId = category.id;

    const [adminUser, orgUser, customer1, customer2] = await userRepo.save([
      userRepo.create({
        email: `e2e-admin-${runTag}@example.com`,
        passwordHash: 'e2e-hash',
        fullName: 'E2E Admin',
        role: UserRole.ADMIN,
        refreshTokenHash: 'e2e-session-hash',
      }),
      userRepo.create({
        email: orgEmail,
        passwordHash: 'e2e-hash',
        fullName: 'E2E Organizer',
        phone: '0987654321',
        role: UserRole.ORGANIZER,
        organizerStatus: OrganizerStatus.APPROVED,
        organizationName: 'E2E Organizer Hub',
        refreshTokenHash: 'e2e-session-hash',
      }),
      userRepo.create({
        email: customer1Email,
        passwordHash: 'e2e-hash',
        fullName: 'E2E Customer One',
        phone: '0901112223',
        role: UserRole.CUSTOMER,
        refreshTokenHash: 'e2e-session-hash',
      }),
      userRepo.create({
        email: `e2e-cus2-${runTag}@example.com`,
        passwordHash: 'e2e-hash',
        fullName: 'E2E Customer Two',
        role: UserRole.CUSTOMER,
        refreshTokenHash: 'e2e-session-hash',
      }),
    ]);
    createdUserIds.push(adminUser.id, orgUser.id, customer1.id, customer2.id);

    const startTime = new Date(Date.now() - 3 * 24 * 3600 * 1000);
    const endTime = new Date(Date.now() - 2 * 24 * 3600 * 1000);

    const [eventPrimary, eventSecondary, eventNoUsed] = await eventRepo.save([
      eventRepo.create({
        categoryId: category.id,
        organizerId: orgUser.id,
        title: `E2E Event Primary ${runTag}`,
        slug: `e2e-event-primary-${runTag}`,
        description: 'Sự kiện chính dùng kiểm thử khiếu nại E2E.',
        venueName: 'Nhà hát E2E',
        address: '01 Đường E2E',
        city: 'Hà Nội',
        startTime,
        endTime,
        status: EventStatus.PUBLISHED,
      }),
      eventRepo.create({
        categoryId: category.id,
        organizerId: orgUser.id,
        title: `E2E Event Secondary ${runTag}`,
        slug: `e2e-event-secondary-${runTag}`,
        description: 'Sự kiện phụ kiểm thử xóa khiếu nại E2E.',
        venueName: 'Sân khấu E2E 2',
        address: '02 Đường E2E',
        city: 'TP. Hồ Chí Minh',
        startTime,
        endTime,
        status: EventStatus.PUBLISHED,
      }),
      eventRepo.create({
        categoryId: category.id,
        organizerId: orgUser.id,
        title: `E2E Event NoUsed ${runTag}`,
        slug: `e2e-event-nouseds-${runTag}`,
        description: 'Sự kiện chưa check-in cho E2E.',
        venueName: 'Sân khấu E2E 3',
        address: '03 Đường E2E',
        city: 'Đà Nẵng',
        startTime,
        endTime,
        status: EventStatus.PUBLISHED,
      }),
    ]);
    createdEventIds.push(eventPrimary.id, eventSecondary.id, eventNoUsed.id);
    primaryEventId = eventPrimary.id;
    secondaryEventId = eventSecondary.id;
    noUsedEventId = eventNoUsed.id;

    const [tierA1, tierA2, tierUnused, tierB1, tierC1] = await tierRepo.save([
      tierRepo.create({
        eventId: eventPrimary.id,
        name: 'Standard Pass',
        price: 100000,
        totalQuantity: 100,
      }),
      tierRepo.create({
        eventId: eventPrimary.id,
        name: 'Pro Builder',
        price: 200000,
        totalQuantity: 100,
      }),
      tierRepo.create({
        eventId: eventPrimary.id,
        name: 'Unused Tier',
        price: 300000,
        totalQuantity: 100,
      }),
      tierRepo.create({
        eventId: eventSecondary.id,
        name: 'VIP Pass',
        price: 250000,
        totalQuantity: 100,
      }),
      tierRepo.create({
        eventId: eventNoUsed.id,
        name: 'General Pass',
        price: 150000,
        totalQuantity: 100,
      }),
    ]);
    createdTierIds.push(
      tierA1.id,
      tierA2.id,
      tierUnused.id,
      tierB1.id,
      tierC1.id,
    );
    primaryTier1Id = tierA1.id;
    primaryTier2Id = tierA2.id;
    unusedTierId = tierUnused.id;
    secondaryTierId = tierB1.id;

    await insertOrderWithTicket({
      orderCode: `E2E-ORD1-${runTag}`,
      userId: customer1.id,
      eventId: eventPrimary.id,
      tiers: [
        { tier: tierA1, status: TicketStatus.USED },
        { tier: tierA2, status: TicketStatus.USED },
      ],
    });
    await insertOrderWithTicket({
      orderCode: `E2E-ORD2-${runTag}`,
      userId: orgUser.id,
      eventId: eventPrimary.id,
      tiers: [{ tier: tierA1, status: TicketStatus.USED }],
    });
    await insertOrderWithTicket({
      orderCode: `E2E-ORD3-${runTag}`,
      userId: customer1.id,
      eventId: eventNoUsed.id,
      tiers: [{ tier: tierC1, status: TicketStatus.VALID }],
    });
    await insertOrderWithTicket({
      orderCode: `E2E-ORD4-${runTag}`,
      userId: customer2.id,
      eventId: eventPrimary.id,
      tiers: [{ tier: tierA1, status: TicketStatus.USED }],
    });
    await insertOrderWithTicket({
      orderCode: `E2E-ORD5-${runTag}`,
      userId: customer2.id,
      eventId: eventSecondary.id,
      tiers: [{ tier: tierB1, status: TicketStatus.USED }],
    });

    [adminToken, orgToken, customer1Token, customer2Token] = await Promise.all([
      signToken(adminUser),
      signToken(orgUser),
      signToken(customer1),
      signToken(customer2),
    ]);
  });

  afterAll(async () => {
    if (complaintRepo) {
      if (createdComplaintIds.length > 0) {
        await complaintRepo.delete(createdComplaintIds);
      }
      if (createdUserIds.length > 0) {
        await complaintRepo.delete({ userId: In(createdUserIds) });
      }
    }
    if (ticketRepo && createdTicketIds.length > 0) {
      await ticketRepo.delete(createdTicketIds);
    }
    if (orderItemRepo && createdOrderIds.length > 0) {
      await orderItemRepo.delete({ orderId: In(createdOrderIds) });
    }
    if (dataSource && createdOrderIds.length > 0) {
      const placeholders = createdOrderIds.map(() => '?').join(', ');
      await dataSource.query(
        `DELETE FROM orders WHERE id IN (${placeholders})`,
        createdOrderIds,
      );
    }
    if (tierRepo && createdTierIds.length > 0) {
      await tierRepo.delete(createdTierIds);
    }
    if (eventRepo && createdEventIds.length > 0) {
      await eventRepo.delete(createdEventIds);
    }
    if (categoryRepo && createdCategoryId !== null) {
      await categoryRepo.delete(createdCategoryId);
    }
    if (userRepo && createdUserIds.length > 0) {
      await userRepo.delete(createdUserIds);
    }
    if (app) {
      await app.close();
    }
  });

  it('enforces authentication, role-based access, and absence of Organizer complaint endpoints', async () => {
    await request(app.getHttpServer())
      .get('/complaints/my/events')
      .expect(401);
    await request(app.getHttpServer()).get('/admin/complaints').expect(401);

    await request(app.getHttpServer())
      .get('/organizer/complaints')
      .set('Authorization', `Bearer ${orgToken}`)
      .expect(404);
    await request(app.getHttpServer())
      .get('/admin/complaints')
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/admin/complaints')
      .set('Authorization', `Bearer ${orgToken}`)
      .expect(403);
  });

  it(
    'runs the full E2E lifecycle: Customer create/update -> Admin PROCESSING -> Customer lock -> Admin RESOLVED -> delete PENDING',
    async () => {
    // 1. Self-complaint blocked for Organizer on their own event
    const orgEventsRes = await request(app.getHttpServer())
      .get('/complaints/my/events?page=1&perPage=20')
      .set('Authorization', `Bearer ${orgToken}`)
      .expect(200);
    const orgEventsBody = orgEventsRes.body as {
      data: TestCustomerEventItem[];
    };
    expect(
      orgEventsBody.data.some((item) => item.eventId === primaryEventId),
    ).toBe(false);

    await request(app.getHttpServer())
      .get(`/complaints/my/events/${primaryEventId}`)
      .set('Authorization', `Bearer ${orgToken}`)
      .expect(403);

    // 2. Customer without USED ticket on eventNoUsed is forbidden (403)
    await request(app.getHttpServer())
      .get(`/complaints/my/events/${noUsedEventId}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(403);

    // 3. Customer eligible list supports categoryId filter & pagination
    const customerListRes = await request(app.getHttpServer())
      .get(
        `/complaints/my/events?page=1&perPage=5&categoryId=${createdCategoryId}`,
      )
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(200);
    const customerListBody = customerListRes.body as {
      data: TestCustomerEventItem[];
      meta: TestResponseMeta;
    };
    expect(customerListBody.meta.page).toBe(1);
    expect(
      customerListBody.data.some((item) => item.eventId === primaryEventId),
    ).toBe(true);

    // 4. Rejects legacy rating/target fields & unused tiers (400)
    await request(app.getHttpServer())
      .post('/complaints')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        eventId: primaryEventId,
        title: 'Sai schema cũ',
        content: 'Nội dung kiểm tra ValidationPipe.',
        rating: 5,
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/complaints')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        eventId: primaryEventId,
        target: 'ORGANIZER',
        title: 'Truyền thừa target cũ',
        content: 'Nội dung kiểm tra ValidationPipe.',
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/complaints')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        eventId: primaryEventId,
        title: 'Thiếu quyền hạng vé',
        content: 'Nội dung kiểm tra chọn hạng vé.',
        selectedTierIds: [unusedTierId],
      })
      .expect(400);

    // 5. Customer1 creates 1 complaint on primaryEvent
    const createRes = await request(app.getHttpServer())
      .post('/complaints')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        eventId: primaryEventId,
        title: 'E2E Check-in khu vực Workshop chậm',
        content: 'Xếp hàng 45 phút chưa vào được hội trường chính.',
        selectedTierIds: [primaryTier1Id],
        imageUrl: 'https://example.com/e2e-proof.jpg',
      })
      .expect(201);

    const createdComplaint = (
      createRes.body as { complaint: TestCustomerComplaint }
    ).complaint;
    createdComplaintIds.push(createdComplaint.id);

    expect(createdComplaint.status).toBe(ComplaintStatus.PENDING);
    expect(createdComplaint.attendedTiers).toEqual([
      { tierId: primaryTier1Id, tierName: 'Standard Pass' },
    ]);
    expect(createdComplaint.imageUrl).toBe('https://example.com/e2e-proof.jpg');
    expect(createdComplaint.canEdit).toBe(true);

    // 6. Duplicate complaint on same eventId blocked (409)
    await request(app.getHttpServer())
      .post('/complaints')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        eventId: primaryEventId,
        title: 'Khiếu nại trùng',
        content: 'Gửi lần thứ 2 cho cùng một sự kiện.',
        selectedTierIds: [primaryTier1Id],
      })
      .expect(409);

    // 7. IDOR update/delete blocked for another customer (403)
    await request(app.getHttpServer())
      .patch(`/complaints/${createdComplaint.id}`)
      .set('Authorization', `Bearer ${customer2Token}`)
      .send({ title: 'Sửa trộm đơn' })
      .expect(403);

    // 8. Customer1 updates complaint title, clears imageUrl (null), and updates snapshot to 2 tiers
    const patchRes = await request(app.getHttpServer())
      .patch(`/complaints/${createdComplaint.id}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        title: 'E2E Đã cập nhật khiếu nại',
        imageUrl: null,
        selectedTierIds: [primaryTier1Id, primaryTier2Id],
      })
      .expect(200);
    const updatedComplaint = (
      patchRes.body as { complaint: TestCustomerComplaint }
    ).complaint;
    expect(updatedComplaint.imageUrl).toBeNull();
    expect(updatedComplaint.attendedTierNames).toEqual([
      'Standard Pass',
      'Pro Builder',
    ]);

    // 9. Admin detail endpoint + move complaint to PROCESSING -> Customer complaint locks
    const adminDetailRes = await request(app.getHttpServer())
      .get(`/admin/complaints/${createdComplaint.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const adminDetailBody = adminDetailRes.body as {
      id: number;
      complainer?: { email?: string; phone?: string | null };
      event?: {
        organizer?: { organizationName?: string | null; email?: string };
      };
    };
    expect(adminDetailBody.id).toBe(createdComplaint.id);
    expect(adminDetailBody.complainer?.email).toBe(customer1Email);
    expect(adminDetailBody.event?.organizer?.email).toBe(orgEmail);

    await request(app.getHttpServer())
      .patch(`/admin/complaints/${createdComplaint.id}/handle`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: ComplaintStatus.PROCESSING,
        adminReply: 'Admin đã tiếp nhận và đang kiểm tra.',
      })
      .expect(200);

    // Intake (PROCESSING) can only be saved once
    await request(app.getHttpServer())
      .patch(`/admin/complaints/${createdComplaint.id}/handle`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: ComplaintStatus.PROCESSING,
        adminReply: 'Bấm tiếp nhận lần 2.',
      })
      .expect(400);

    const cusProcessingRes = await request(app.getHttpServer())
      .get(`/complaints/my/events/${primaryEventId}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(200);
    const cusProcessingItem = cusProcessingRes.body as TestCustomerEventItem;
    expect(cusProcessingItem.hasComplaint).toBe(true);
    expect(cusProcessingItem.complaint?.status).toBe(
      ComplaintStatus.PROCESSING,
    );
    expect(cusProcessingItem.complaint?.isLocked).toBe(true);
    expect(cusProcessingItem.complaint?.canEdit).toBe(false);
    expect(cusProcessingItem.complaint?.canDelete).toBe(false);

    await request(app.getHttpServer())
      .patch(`/complaints/${createdComplaint.id}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ title: 'Sửa khi đang xử lý' })
      .expect(403);
    await request(app.getHttpServer())
      .delete(`/complaints/${createdComplaint.id}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(403);

    // 10. Admin RESOLVED requires non-empty adminReply (400)
    await request(app.getHttpServer())
      .patch(`/admin/complaints/${createdComplaint.id}/handle`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: ComplaintStatus.RESOLVED,
        adminReply: '   ',
      })
      .expect(400);

    // 11. Admin resolves -> Customer sees adminReply, RESOLVED immutable
    const adminResolveRes = await request(app.getHttpServer())
      .patch(`/admin/complaints/${createdComplaint.id}/handle`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: ComplaintStatus.RESOLVED,
        adminReply: 'Đã phối hợp cùng BTC hoàn 100% giá trị vé.',
      })
      .expect(200);
    const adminResolvedComplaint = (
      adminResolveRes.body as {
        complaint: {
          intakeReply: string | null;
          adminReply: string | null;
        };
      }
    ).complaint;
    expect(adminResolvedComplaint.intakeReply).toBe(
      'Admin đã tiếp nhận và đang kiểm tra.',
    );
    expect(adminResolvedComplaint.adminReply).toBe(
      'Đã phối hợp cùng BTC hoàn 100% giá trị vé.',
    );

    // Editing after RESOLVED is blocked (400)
    await request(app.getHttpServer())
      .patch(`/admin/complaints/${createdComplaint.id}/handle`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: ComplaintStatus.RESOLVED,
        adminReply: 'Thử sửa lại sau khi đã chốt.',
      })
      .expect(400);

    const adminListRes = await request(app.getHttpServer())
      .get('/admin/complaints')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const adminListBody = adminListRes.body as {
      summary: {
        totalComplaints: number;
        pendingCount: number;
        processingCount: number;
        resolvedCount: number;
      };
      data: Array<{
        id: number;
        status: ComplaintStatus;
        adminReply: string | null;
        complainer?: { email?: string };
        handler?: { fullName: string };
      }>;
    };
    expect(adminListBody.summary.totalComplaints).toBeGreaterThanOrEqual(1);
    expect(adminListBody.summary.resolvedCount).toBeGreaterThanOrEqual(1);
    const foundAdmin = adminListBody.data.find(
      (item) => item.id === createdComplaint.id,
    );
    expect(foundAdmin?.status).toBe(ComplaintStatus.RESOLVED);
    expect(foundAdmin?.adminReply).toBe(
      'Đã phối hợp cùng BTC hoàn 100% giá trị vé.',
    );
    expect(foundAdmin?.complainer?.email).toBe(customer1Email);
    expect(foundAdmin?.handler?.fullName).toBeDefined();

    const cusResolvedRes = await request(app.getHttpServer())
      .get(`/complaints/my/events/${primaryEventId}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(200);
    const cusResolvedItem = cusResolvedRes.body as TestCustomerEventItem;
    expect(cusResolvedItem.complaint?.status).toBe(ComplaintStatus.RESOLVED);
    expect(cusResolvedItem.complaint?.adminReply).toBe(
      'Đã phối hợp cùng BTC hoàn 100% giá trị vé.',
    );
    expect(cusResolvedItem.complaint?.isLocked).toBe(true);

    // 12. Admin direct resolve from PENDING + Customer delete while PENDING
    const tempCreateRes = await request(app.getHttpServer())
      .post('/complaints')
      .set('Authorization', `Bearer ${customer2Token}`)
      .send({
        eventId: primaryEventId,
        title: 'E2E Test chốt trực tiếp / xóa khi PENDING',
        content: 'Nội dung kiểm tra luồng chốt thẳng hoặc xóa đơn khiếu nại.',
        selectedTierIds: [primaryTier1Id],
      })
      .expect(201);
    const tempId = (tempCreateRes.body as { complaint: { id: number } })
      .complaint.id;
    createdComplaintIds.push(tempId);

    const directResolveRes = await request(app.getHttpServer())
      .patch(`/admin/complaints/${tempId}/handle`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: ComplaintStatus.RESOLVED,
        adminReply: 'Chốt xử lý trực tiếp từ PENDING.',
      })
      .expect(200);
    expect(
      (directResolveRes.body as { complaint: { status: ComplaintStatus } })
        .complaint.status,
    ).toBe(ComplaintStatus.RESOLVED);

    // Delete flow verified via fresh complaint on secondaryEvent for customer2
    const delCreateRes = await request(app.getHttpServer())
      .post('/complaints')
      .set('Authorization', `Bearer ${customer2Token}`)
      .send({
        eventId: secondaryEventId,
        title: 'E2E Test xóa khi PENDING',
        content: 'Nội dung kiểm tra xóa đơn PENDING.',
        selectedTierIds: [secondaryTierId],
      })
      .expect(201);
    const delId = (delCreateRes.body as { complaint: { id: number } })
      .complaint.id;
    createdComplaintIds.push(delId);

    await request(app.getHttpServer())
      .delete(`/complaints/${delId}`)
      .set('Authorization', `Bearer ${customer2Token}`)
      .expect(200);

    const afterDeleteRes = await request(app.getHttpServer())
      .get(`/complaints/my/events/${secondaryEventId}`)
      .set('Authorization', `Bearer ${customer2Token}`)
      .expect(200);
    expect((afterDeleteRes.body as TestCustomerEventItem).hasComplaint).toBe(
      false,
    );
    expect((afterDeleteRes.body as TestCustomerEventItem).complaint).toBeNull();
  },
    30_000,
  );
});
