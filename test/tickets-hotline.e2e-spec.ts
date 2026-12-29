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
import { Event } from '../src/events/entities/event.entity.js';
import { EventStatus } from '../src/events/enums/event-status.enum.js';
import { OrderItem } from '../src/orders/entities/order-item.entity.js';
import { OrderStatus } from '../src/orders/enums/order-status.enum.js';
import { TicketTier } from '../src/tickets/entities/ticket-tier.entity.js';
import { Ticket } from '../src/tickets/entities/ticket.entity.js';
import { TicketStatus } from '../src/tickets/enums/ticket-status.enum.js';
import { User } from '../src/users/entities/user.entity.js';
import { OrganizerStatus } from '../src/users/enums/organizer-status.enum.js';

interface TestMyTicketResponse {
  id: number;
  eventId: number;
  ticketCode: string;
  event?: {
    id: number;
    title: string;
    hotline?: string | null;
    organizerName?: string | null;
    supportHotline?: string | null;
    organizer?: unknown;
  };
}

describe('Organizer Event Hotline on Tickets & QR (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let categoryRepo: Repository<Category>;
  let userRepo: Repository<User>;
  let eventRepo: Repository<Event>;
  let tierRepo: Repository<TicketTier>;
  let orderItemRepo: Repository<OrderItem>;
  let ticketRepo: Repository<Ticket>;
  let jwtService: JwtService;
  let accessSecret: string;

  const createdTicketIds: number[] = [];
  const createdOrderIds: number[] = [];
  const createdTierIds: number[] = [];
  const createdEventIds: number[] = [];
  const createdUserIds: number[] = [];
  let createdCategoryId: number | null = null;

  let orgToken = '';
  let customerToken = '';
  let orgUserId = 0;
  let customerId = 0;
  let eventWithHotlineId = 0;
  let eventWithHotlineSlug = '';
  let eventFallbackId = 0;
  let eventFallbackSlug = '';

  const signToken = (user: User) =>
    jwtService.signAsync(
      {
        sub: user.id,
        email: user.email,
        role: user.role,
      },
      { secret: accessSecret, expiresIn: '15m' },
    );

  const insertTicketFixture = async (params: {
    orderCode: string;
    eventId: number;
    tier: TicketTier;
  }) => {
    const insertResult: unknown = await dataSource.query(
      `INSERT INTO orders (order_code, user_id, event_id, total_amount, status, payment_method) VALUES (?, ?, ?, ?, ?, ?)`,
      [
        params.orderCode,
        customerId,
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
      throw new Error('Failed to insert E2E order');
    }
    createdOrderIds.push(orderId);

    const orderItem = await orderItemRepo.save(
      orderItemRepo.create({
        orderId,
        ticketTierId: params.tier.id,
        tierName: params.tier.name,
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
        userId: customerId,
        ticketTierId: params.tier.id,
        ticketCode: `${params.orderCode}-T1`,
        status: TicketStatus.VALID,
      }),
    );
    createdTicketIds.push(ticket.id);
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
    const category = await categoryRepo.save(
      categoryRepo.create({
        name: `E2E Hotline Cat ${runTag}`,
        slug: `e2e-hotline-cat-${runTag}`,
        isActive: true,
      }),
    );
    createdCategoryId = category.id;

    const [orgUser, customerUser] = await userRepo.save([
      userRepo.create({
        email: `e2e-hotline-org-${runTag}@example.com`,
        passwordHash: 'e2e-hash',
        fullName: 'Hotline Organizer',
        phone: '0909888777',
        role: UserRole.ORGANIZER,
        organizerStatus: OrganizerStatus.APPROVED,
        organizationName: 'E2E Hotline Hub',
        refreshTokenHash: 'e2e-session-hash',
      }),
      userRepo.create({
        email: `e2e-hotline-cus-${runTag}@example.com`,
        passwordHash: 'e2e-hash',
        fullName: 'Hotline Customer',
        role: UserRole.CUSTOMER,
        refreshTokenHash: 'e2e-session-hash',
      }),
    ]);
    createdUserIds.push(orgUser.id, customerUser.id);
    orgUserId = orgUser.id;
    customerId = customerUser.id;

    const startTime = new Date(Date.now() + 2 * 24 * 3600 * 1000);
    const endTime = new Date(Date.now() + 3 * 24 * 3600 * 1000);

    const [evHotline, evFallback] = await eventRepo.save([
      eventRepo.create({
        categoryId: category.id,
        organizerId: orgUserId,
        title: `E2E Dedicated Hotline ${runTag}`,
        slug: `e2e-dedicated-hotline-${runTag}`,
        description: 'Sự kiện có hotline riêng.',
        venueName: 'Nhà hát E2E',
        address: '10 Đường A',
        city: 'TP. Hồ Chí Minh',
        hotline: '1900 6408',
        startTime,
        endTime,
        status: EventStatus.PUBLISHED,
      }),
      eventRepo.create({
        categoryId: category.id,
        organizerId: orgUserId,
        title: `E2E Fallback Hotline ${runTag}`,
        slug: `e2e-fallback-hotline-${runTag}`,
        description: 'Sự kiện không nhập hotline riêng.',
        venueName: 'Nhà hát B',
        address: '20 Đường B',
        city: 'Hà Nội',
        hotline: null,
        startTime,
        endTime,
        status: EventStatus.PUBLISHED,
      }),
    ]);
    createdEventIds.push(evHotline.id, evFallback.id);
    eventWithHotlineId = evHotline.id;
    eventWithHotlineSlug = evHotline.slug;
    eventFallbackId = evFallback.id;
    eventFallbackSlug = evFallback.slug;

    const [tier1, tier2] = await tierRepo.save([
      tierRepo.create({
        eventId: evHotline.id,
        name: 'VIP Seat',
        price: 100000,
        totalQuantity: 50,
      }),
      tierRepo.create({
        eventId: evFallback.id,
        name: 'Standard Seat',
        price: 50000,
        totalQuantity: 50,
      }),
    ]);
    createdTierIds.push(tier1.id, tier2.id);

    await insertTicketFixture({
      orderCode: `E2E-HL1-${runTag}`,
      eventId: evHotline.id,
      tier: tier1,
    });
    await insertTicketFixture({
      orderCode: `E2E-HL2-${runTag}`,
      eventId: evFallback.id,
      tier: tier2,
    });

    [orgToken, customerToken] = await Promise.all([
      signToken(orgUser),
      signToken(customerUser),
    ]);
  });

  afterAll(async () => {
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

  it(
    'creates/updates event hotline, exposes supportHotline on public event detail & GET /tickets/my-tickets, and hides raw organizer phone/email',
    async () => {
      // 1. Public event list hides hotline; public event detail resolves supportHotline without leaking raw phone/email
      const publicListRes = await request(app.getHttpServer())
        .get(`/events?q=${encodeURIComponent(eventWithHotlineSlug.slice(0, 16))}`)
        .expect(200);
      const listItems = (
        publicListRes.body as {
          data: Array<{
            hotline?: unknown;
            supportHotline?: unknown;
            organizer?: { phone?: unknown };
          }>;
        }
      ).data;
      for (const item of listItems) {
        expect(item.hotline).toBeUndefined();
        expect(item.supportHotline).toBeUndefined();
        expect(item.organizer?.phone).toBeUndefined();
      }

      const publicRes = await request(app.getHttpServer())
        .get(`/events/${eventWithHotlineSlug}`)
        .expect(200);
      const publicBody = publicRes.body as {
        hotline?: unknown;
        supportHotline?: string | null;
        organizer?: {
          organizationName?: string | null;
          phone?: unknown;
          email?: unknown;
        };
      };
      expect(publicBody.hotline).toBeUndefined();
      expect(publicBody.supportHotline).toBe('1900 6408');
      expect(publicBody.organizer?.organizationName).toBe('E2E Hotline Hub');
      expect(publicBody.organizer?.phone).toBeUndefined();
      expect(publicBody.organizer?.email).toBeUndefined();

      const publicFallbackRes = await request(app.getHttpServer())
        .get(`/events/${eventFallbackSlug}`)
        .expect(200);
      const publicFallbackBody = publicFallbackRes.body as {
        supportHotline?: string | null;
        organizer?: { phone?: unknown };
      };
      expect(publicFallbackBody.supportHotline).toBe('0909888777');
      expect(publicFallbackBody.organizer?.phone).toBeUndefined();

      // 2. Organizer can create an event with optional hotline (and invalid hotline is 400)
      await request(app.getHttpServer())
        .post('/organizer/events')
        .set('Authorization', `Bearer ${orgToken}`)
        .send({
          categoryId: createdCategoryId,
          title: 'Invalid Hotline Event',
          description: 'Mô tả sự kiện.',
          venueName: 'Hall',
          address: '123',
          city: 'Hà Nội',
          hotline: 'abc-invalid',
          startTime: '2027-02-01T10:00:00Z',
          endTime: '2027-02-01T12:00:00Z',
        })
        .expect(400);

      const orgCreateRes = await request(app.getHttpServer())
        .post('/organizer/events')
        .set('Authorization', `Bearer ${orgToken}`)
        .send({
          categoryId: createdCategoryId,
          title: 'E2E Created With Hotline',
          description: 'Mô tả sự kiện mới.',
          venueName: 'Hall',
          address: '123',
          city: 'Hà Nội',
          hotline: '  +84 28 3822 1234  ',
          startTime: '2027-02-01T10:00:00Z',
          endTime: '2027-02-01T12:00:00Z',
        })
        .expect(201);
      const createdEv = (
        orgCreateRes.body as { event: { id: number; hotline: string | null } }
      ).event;
      createdEventIds.push(createdEv.id);
      expect(createdEv.hotline).toBe('+84 28 3822 1234');

      // 3. GET /tickets/my-tickets resolves dedicated event.hotline first
      const dedicatedTicketsRes = await request(app.getHttpServer())
        .get(`/tickets/my-tickets?eventId=${eventWithHotlineId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);
      const dedicatedList = dedicatedTicketsRes.body as TestMyTicketResponse[];
      expect(dedicatedList).toHaveLength(1);
      expect(dedicatedList[0].event?.organizerName).toBe('E2E Hotline Hub');
      expect(dedicatedList[0].event?.supportHotline).toBe('1900 6408');
      expect(dedicatedList[0].event?.organizer).toBeUndefined();
      expect(dedicatedList[0].event?.hotline).toBeUndefined();

      // 4. GET /tickets/my-tickets falls back to organizer.phone when event.hotline is null
      const fallbackTicketsRes = await request(app.getHttpServer())
        .get(`/tickets/my-tickets?eventId=${eventFallbackId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);
      const fallbackList = fallbackTicketsRes.body as TestMyTicketResponse[];
      expect(fallbackList).toHaveLength(1);
      expect(fallbackList[0].event?.supportHotline).toBe('0909888777');

      // 5. Organizer updates dedicated hotline via PATCH -> reflected on /tickets/my-tickets, then cleared -> null fallback
      await request(app.getHttpServer())
        .patch(`/organizer/events/${eventWithHotlineId}`)
        .set('Authorization', `Bearer ${orgToken}`)
        .send({ hotline: '1800 9999' })
        .expect(200);

      const updatedTicketsRes = await request(app.getHttpServer())
        .get(`/tickets/my-tickets?eventId=${eventWithHotlineId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);
      expect(
        (updatedTicketsRes.body as TestMyTicketResponse[])[0].event
          ?.supportHotline,
      ).toBe('1800 9999');

      await userRepo.update(orgUserId, { phone: null });
      await request(app.getHttpServer())
        .patch(`/organizer/events/${eventWithHotlineId}`)
        .set('Authorization', `Bearer ${orgToken}`)
        .send({ hotline: '' })
        .expect(200);

      const emptyTicketsRes = await request(app.getHttpServer())
        .get(`/tickets/my-tickets?eventId=${eventWithHotlineId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);
      expect(
        (emptyTicketsRes.body as TestMyTicketResponse[])[0].event
          ?.supportHotline,
      ).toBeNull();
    },
    30_000,
  );
});
