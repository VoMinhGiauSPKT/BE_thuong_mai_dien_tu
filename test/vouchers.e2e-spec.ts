import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, type TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource, type Repository } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { Category } from '../src/categories/entities/category.entity.js';
import { UserRole } from '../src/common/enums/user-role.enum.js';
import { Event } from '../src/events/entities/event.entity.js';
import { EventStatus } from '../src/events/enums/event-status.enum.js';
import { TicketTier } from '../src/tickets/entities/ticket-tier.entity.js';
import { User } from '../src/users/entities/user.entity.js';
import { OrganizerStatus } from '../src/users/enums/organizer-status.enum.js';
import { VoucherCodeStatus } from '../src/vouchers/enums/voucher-code-status.enum.js';
import { VoucherDiscountType } from '../src/vouchers/enums/voucher-discount-type.enum.js';
import { VoucherIssuerType } from '../src/vouchers/enums/voucher-issuer-type.enum.js';
import { VoucherStatus } from '../src/vouchers/enums/voucher-status.enum.js';
import { VoucherVisibility } from '../src/vouchers/enums/voucher-visibility.enum.js';

interface VoucherDtoResponse {
  id: number;
  code: string;
  name: string;
  issuerType: VoucherIssuerType;
  status: VoucherStatus;
  visibility: VoucherVisibility;
  discountType: VoucherDiscountType;
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderAmount: number;
  usageLimit: number;
  rejectionReason?: string | null;
}

interface VoucherMutationResponse {
  message?: string;
  voucher?: VoucherDtoResponse;
}

interface VoucherListResponse {
  data: VoucherDtoResponse[];
  meta: {
    total: number;
  };
}

interface VoucherCodeListResponse {
  data: Array<{
    id: number;
    code: string;
    status: VoucherCodeStatus;
  }>;
}

interface AvailableVouchersResponse {
  organizerVouchers: VoucherDtoResponse[];
  platformVouchers: VoucherDtoResponse[];
}

interface PreviewVoucherResponse {
  voucher: {
    id: number;
    code: string;
    isExactCode: boolean;
  };
  subtotalAmount: number;
  discountAmount: number;
  organizerDiscountAmount: number;
  platformDiscountAmount: number;
  totalAmount: number;
}

function unwrapVoucher(body: unknown): VoucherDtoResponse {
  const payload = body as VoucherMutationResponse | VoucherDtoResponse;
  if ('voucher' in payload && payload.voucher) {
    return payload.voucher;
  }
  return payload as VoucherDtoResponse;
}

describe('Vouchers Management & Preview (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let categoryRepo: Repository<Category>;
  let userRepo: Repository<User>;
  let eventRepo: Repository<Event>;
  let tierRepo: Repository<TicketTier>;
  let jwtService: JwtService;
  let accessSecret: string;

  const createdVoucherIds: number[] = [];
  const createdTierIds: number[] = [];
  const createdEventIds: number[] = [];
  const createdUserIds: number[] = [];
  let createdCategoryId: number | null = null;

  let codeSuffix = '';
  let adminUserId = 0;
  let orgUserId = 0;
  let customerId = 0;
  let eventId = 0;

  let adminToken = '';
  let orgToken = '';
  let customerToken = '';

  let publicOrgVoucherId = 0;
  let privateOrgVoucherId = 0;
  let privateExactCode = '';
  let rejectOrgVoucherId = 0;
  let platformVoucherId = 0;

  const signToken = (user: User) =>
    jwtService.signAsync(
      {
        sub: user.id,
        email: user.email,
        role: user.role,
      },
      { secret: accessSecret, expiresIn: '15m' },
    );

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
    jwtService = moduleFixture.get<JwtService>(JwtService);
    const configService = moduleFixture.get<ConfigService>(ConfigService);
    accessSecret = configService.getOrThrow<string>('JWT_ACCESS_SECRET');

    const runTag = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    codeSuffix = `${Date.now().toString(36).slice(-5)}${Math.floor(Math.random() * 100)}`
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, 'X');

    const category = await categoryRepo.save(
      categoryRepo.create({
        name: `E2E Voucher Cat ${runTag}`,
        slug: `e2e-voucher-cat-${runTag}`,
        isActive: true,
      }),
    );
    createdCategoryId = category.id;

    const adminUser = await userRepo.save(
      userRepo.create({
        email: `e2e.vadmin.${runTag}@example.com`,
        passwordHash: 'hashed-e2e',
        fullName: 'E2E Voucher Admin',
        role: UserRole.ADMIN,
        isActive: true,
        refreshTokenHash: 'e2e-session-hash',
      }),
    );
    adminUserId = adminUser.id;
    createdUserIds.push(adminUser.id);

    const orgUser = await userRepo.save(
      userRepo.create({
        email: `e2e.vorg.${runTag}@example.com`,
        passwordHash: 'hashed-e2e',
        fullName: 'E2E Voucher Organizer',
        phone: '0909555666',
        role: UserRole.ORGANIZER,
        organizerStatus: OrganizerStatus.APPROVED,
        organizationName: 'E2E Voucher Org',
        isActive: true,
        refreshTokenHash: 'e2e-session-hash',
      }),
    );
    orgUserId = orgUser.id;
    createdUserIds.push(orgUser.id);

    const customerUser = await userRepo.save(
      userRepo.create({
        email: `e2e.vcust.${runTag}@example.com`,
        passwordHash: 'hashed-e2e',
        fullName: 'E2E Voucher Customer',
        role: UserRole.CUSTOMER,
        isActive: true,
        refreshTokenHash: 'e2e-session-hash',
      }),
    );
    customerId = customerUser.id;
    createdUserIds.push(customerUser.id);

    const event = await eventRepo.save(
      eventRepo.create({
        categoryId: category.id,
        organizerId: orgUser.id,
        approvedBy: adminUser.id,
        title: `E2E Voucher Concert ${runTag}`,
        slug: `e2e-voucher-concert-${runTag}`,
        description: 'Sự kiện kiểm thử voucher.',
        venueName: 'E2E Arena',
        address: '10 Nguyễn Huệ',
        city: 'TP. Hồ Chí Minh',
        startTime: new Date('2027-06-15T18:00:00.000Z'),
        endTime: new Date('2027-06-15T22:00:00.000Z'),
        status: EventStatus.PUBLISHED,
      }),
    );
    eventId = event.id;
    createdEventIds.push(event.id);

    const tier = await tierRepo.save(
      tierRepo.create({
        eventId: event.id,
        name: 'Standard Pass',
        price: 500000,
        totalQuantity: 100,
        soldQuantity: 0,
      }),
    );
    createdTierIds.push(tier.id);

    [adminToken, orgToken, customerToken] = await Promise.all([
      signToken(adminUser),
      signToken(orgUser),
      signToken(customerUser),
    ]);
  }, 30_000);

  afterAll(async () => {
    if (dataSource && createdVoucherIds.length > 0) {
      const voucherPlaceholders = createdVoucherIds.map(() => '?').join(', ');
      await dataSource.query(
        `DELETE FROM voucher_codes WHERE voucher_id IN (${voucherPlaceholders})`,
        createdVoucherIds,
      );
      await dataSource.query(
        `DELETE FROM vouchers WHERE id IN (${voucherPlaceholders})`,
        createdVoucherIds,
      );
    }
    if (dataSource && createdUserIds.length > 0) {
      const userPlaceholders = createdUserIds.map(() => '?').join(', ');
      await dataSource.query(
        `DELETE FROM security_logs WHERE user_id IN (${userPlaceholders})`,
        createdUserIds,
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
  }, 30_000);

  it(
    'allows organizer to create public/private vouchers, validates ceiling rules, lists codes, and updates private voucher',
    async () => {
      const startAt = new Date(Date.now() - 3600_000).toISOString();
      const eventWindowEnd = '2027-06-15T21:00:00.000Z';

      // Cheapest paid tier is 500,000 => max 50% fixed discount = 250,000
      await request(app.getHttpServer())
        .post('/organizer/vouchers')
        .set('Authorization', `Bearer ${orgToken}`)
        .send({
          code: `E2EBAD_${codeSuffix}`,
          name: 'Invalid Fixed Voucher',
          discountType: VoucherDiscountType.FIXED_AMOUNT,
          discountValue: 300000,
          minOrderAmount: 300000,
          usageLimit: 2,
          visibility: VoucherVisibility.PUBLIC,
          startAt,
          endAt: eventWindowEnd,
          eventId,
        })
        .expect(400);

      // Create PUBLIC organizer voucher => enters PENDING_APPROVAL
      const pubRes = await request(app.getHttpServer())
        .post('/organizer/vouchers')
        .set('Authorization', `Bearer ${orgToken}`)
        .send({
          code: `E2EPUB_${codeSuffix}`,
          name: 'Ưu đãi E2E Public 20%',
          discountType: VoucherDiscountType.PERCENT,
          discountValue: 20,
          maxDiscountAmount: 100000,
          minOrderAmount: 200000,
          usageLimit: 3,
          visibility: VoucherVisibility.PUBLIC,
          startAt,
          endAt: eventWindowEnd,
          eventId,
        })
        .expect(201);

      const pubVoucher = unwrapVoucher(pubRes.body);
      createdVoucherIds.push(pubVoucher.id);
      publicOrgVoucherId = pubVoucher.id;
      expect(pubVoucher.issuerType).toBe(VoucherIssuerType.ORGANIZER);
      expect(pubVoucher.status).toBe(VoucherStatus.PENDING_APPROVAL);

      // Verify generated voucher_codes count & AVAILABLE status
      const codesRes = await request(app.getHttpServer())
        .get(`/organizer/vouchers/${pubVoucher.id}/codes?perPage=10`)
        .set('Authorization', `Bearer ${orgToken}`)
        .expect(200);
      const codesBody = codesRes.body as VoucherCodeListResponse;
      expect(codesBody.data).toHaveLength(3);
      expect(
        codesBody.data.every((c) => c.status === VoucherCodeStatus.AVAILABLE),
      ).toBe(true);

      // Create PRIVATE organizer voucher => ACTIVE immediately
      const privRes = await request(app.getHttpServer())
        .post('/organizer/vouchers')
        .set('Authorization', `Bearer ${orgToken}`)
        .send({
          code: `E2EPRV_${codeSuffix}`,
          name: 'Mã riêng E2E 50K',
          discountType: VoucherDiscountType.FIXED_AMOUNT,
          discountValue: 50000,
          minOrderAmount: 200000,
          usageLimit: 2,
          visibility: VoucherVisibility.PRIVATE,
          startAt,
          endAt: eventWindowEnd,
          eventId,
        })
        .expect(201);

      const privVoucher = unwrapVoucher(privRes.body);
      createdVoucherIds.push(privVoucher.id);
      privateOrgVoucherId = privVoucher.id;
      expect(privVoucher.status).toBe(VoucherStatus.ACTIVE);

      const privCodesRes = await request(app.getHttpServer())
        .get(`/organizer/vouchers/${privVoucher.id}/codes?perPage=10`)
        .set('Authorization', `Bearer ${orgToken}`)
        .expect(200);
      const privCodesBody = privCodesRes.body as VoucherCodeListResponse;
      expect(privCodesBody.data).toHaveLength(2);
      privateExactCode = privCodesBody.data[0].code;

      // Update PRIVATE voucher keeps ACTIVE
      const updateRes = await request(app.getHttpServer())
        .patch(`/organizer/vouchers/${privVoucher.id}`)
        .set('Authorization', `Bearer ${orgToken}`)
        .send({ name: 'Mã riêng E2E 50K Updated' })
        .expect(200);
      expect(unwrapVoucher(updateRes.body).status).toBe(VoucherStatus.ACTIVE);

      // Organizer cannot call admin approve endpoint
      await request(app.getHttpServer())
        .patch(`/admin/vouchers/${pubVoucher.id}/approve`)
        .set('Authorization', `Bearer ${orgToken}`)
        .expect(403);
    },
    30_000,
  );

  it(
    'allows admin to approve, reject, lock/unlock organizer vouchers and create platform vouchers',
    async () => {
      const startAt = new Date(Date.now() - 3600_000).toISOString();

      // Approve the organizer public voucher
      const approveRes = await request(app.getHttpServer())
        .patch(`/admin/vouchers/${publicOrgVoucherId}/approve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(unwrapVoucher(approveRes.body).status).toBe(VoucherStatus.ACTIVE);

      // Create another public organizer voucher to test Admin reject
      const toRejectRes = await request(app.getHttpServer())
        .post('/organizer/vouchers')
        .set('Authorization', `Bearer ${orgToken}`)
        .send({
          code: `E2EREJ_${codeSuffix}`,
          name: 'Voucher cần test từ chối',
          discountType: VoucherDiscountType.PERCENT,
          discountValue: 10,
          maxDiscountAmount: 50000,
          minOrderAmount: 200000,
          usageLimit: 1,
          visibility: VoucherVisibility.PUBLIC,
          startAt,
          endAt: '2027-06-15T21:00:00.000Z',
          eventId,
        })
        .expect(201);
      const rejectVoucher = unwrapVoucher(toRejectRes.body);
      createdVoucherIds.push(rejectVoucher.id);
      rejectOrgVoucherId = rejectVoucher.id;

      const rejectRes = await request(app.getHttpServer())
        .patch(`/admin/vouchers/${rejectOrgVoucherId}/reject`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Nội dung chương trình chưa đạt tiêu chuẩn E2E' })
        .expect(200);
      const rejectedBody = unwrapVoucher(rejectRes.body);
      expect(rejectedBody.status).toBe(VoucherStatus.REJECTED);

      // Admin creates PLATFORM voucher scoped by createdCategoryId
      const platRes = await request(app.getHttpServer())
        .post('/admin/vouchers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          code: `E2EPLT_${codeSuffix}`,
          name: 'Ưu đãi Sàn E2E 15%',
          discountType: VoucherDiscountType.PERCENT,
          discountValue: 15,
          maxDiscountAmount: 80000,
          minOrderAmount: 200000,
          usageLimit: 2,
          visibility: VoucherVisibility.PUBLIC,
          startAt,
          endAt: '2027-08-01T00:00:00.000Z',
          categoryId: createdCategoryId,
        })
        .expect(201);
      const platVoucher = unwrapVoucher(platRes.body);
      createdVoucherIds.push(platVoucher.id);
      platformVoucherId = platVoucher.id;
      expect(platVoucher.issuerType).toBe(VoucherIssuerType.PLATFORM);
      expect(platVoucher.status).toBe(VoucherStatus.ACTIVE);

      // Admin lock & unlock private voucher
      const lockRes = await request(app.getHttpServer())
        .patch(`/admin/vouchers/${privateOrgVoucherId}/lock`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Kiểm tra tạm khóa voucher trong E2E' })
        .expect(200);
      expect(unwrapVoucher(lockRes.body).status).toBe(
        VoucherStatus.LOCKED_BY_ADMIN,
      );

      const unlockRes = await request(app.getHttpServer())
        .patch(`/admin/vouchers/${privateOrgVoucherId}/unlock`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(unwrapVoucher(unlockRes.body).status).toBe(VoucherStatus.ACTIVE);

      // Admin query filter
      const listRes = await request(app.getHttpServer())
        .get(`/admin/vouchers?search=${encodeURIComponent(codeSuffix)}&perPage=10`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const listBody = listRes.body as VoucherListResponse;
      expect(listBody.data.length).toBeGreaterThanOrEqual(4);
      expect(orgUserId).toBeGreaterThan(0);
      expect(adminUserId).toBeGreaterThan(0);
    },
    30_000,
  );

  it(
    'exposes active public vouchers for event and calculates preview pricing while rejecting invalid usage',
    async () => {
      const availRes = await request(app.getHttpServer())
        .get(`/vouchers/available?eventId=${eventId}`)
        .expect(200);
      const availBody = availRes.body as AvailableVouchersResponse;

      expect(
        availBody.organizerVouchers.some((v) => v.id === publicOrgVoucherId),
      ).toBe(true);
      expect(
        availBody.organizerVouchers.some((v) => v.id === privateOrgVoucherId),
      ).toBe(false);
      expect(
        availBody.platformVouchers.some((v) => v.id === platformVoucherId),
      ).toBe(true);

      // Preview public organizer voucher by voucherId (20% of 1,000,000 = 200k, capped at 100k)
      const pubPreviewRes = await request(app.getHttpServer())
        .post('/vouchers/preview')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          eventId,
          subtotalAmount: 1000000,
          voucherId: publicOrgVoucherId,
        })
        .expect(201);
      const pubPreview = pubPreviewRes.body as PreviewVoucherResponse;
      expect(pubPreview.discountAmount).toBe(100000);
      expect(pubPreview.organizerDiscountAmount).toBe(100000);
      expect(pubPreview.platformDiscountAmount).toBe(0);
      expect(pubPreview.totalAmount).toBe(900000);

      // Preview private organizer voucher via exact generated code
      const privPreviewRes = await request(app.getHttpServer())
        .post('/vouchers/preview')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          eventId,
          subtotalAmount: 500000,
          voucherCode: privateExactCode,
        })
        .expect(201);
      const privPreview = privPreviewRes.body as PreviewVoucherResponse;
      expect(privPreview.voucher.isExactCode).toBe(true);
      expect(privPreview.discountAmount).toBe(50000);
      expect(privPreview.totalAmount).toBe(450000);

      // Private voucher cannot be previewed by voucherId
      await request(app.getHttpServer())
        .post('/vouchers/preview')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          eventId,
          subtotalAmount: 500000,
          voucherId: privateOrgVoucherId,
        })
        .expect(400);

      // Platform voucher rejects below minOrderAmount (200,000)
      await request(app.getHttpServer())
        .post('/vouchers/preview')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          eventId,
          subtotalAmount: 100000,
          voucherId: platformVoucherId,
        })
        .expect(400);

      // Nonexistent code returns 404 (and logs VOUCHER_ABUSE without error)
      await request(app.getHttpServer())
        .post('/vouchers/preview')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          eventId,
          subtotalAmount: 500000,
          voucherCode: `NO_SUCH_${codeSuffix}`,
        })
        .expect(404);

      expect(customerId).toBeGreaterThan(0);
    },
    30_000,
  );
});
