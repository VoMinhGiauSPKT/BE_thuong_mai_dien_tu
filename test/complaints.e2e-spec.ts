import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, type TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { Repository } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { UserRole } from '../src/common/enums/user-role.enum.js';
import { EventComplaint } from '../src/complaints/entities/event-complaint.entity.js';
import { ComplaintStatus } from '../src/complaints/enums/complaint-status.enum.js';
import { ComplaintTarget } from '../src/complaints/enums/complaint-target.enum.js';
import { User } from '../src/users/entities/user.entity.js';

interface TestResponseMeta {
  total: number;
  page: number;
  perPage: number;
  pageCount: number;
}

interface TestCustomerComplaint {
  id: number;
  target: ComplaintTarget;
  status: ComplaintStatus;
  organizerReply: string | null;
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
  hasOrganizerComplaint: boolean;
  organizerComplaint: TestCustomerComplaint | null;
  hasAdminComplaint: boolean;
  adminComplaint: TestCustomerComplaint | null;
}

interface TestOrganizerResponse {
  data: Array<{
    id: number;
    eventId: number;
    target: ComplaintTarget;
    status: ComplaintStatus;
    organizerReply: string | null;
    complainer?: { id: number; fullName: string; email?: string };
  }>;
  meta: TestResponseMeta;
}

describe('Complaints 3-party workflow (e2e)', () => {
  let app: INestApplication<App>;
  let complaintRepo: Repository<EventComplaint>;
  let userRepo: Repository<User>;
  let jwtService: JwtService;
  let accessSecret: string;

  const createdComplaintIds: number[] = [];
  const seededSessionUserIds: number[] = [];

  let adminToken = '';
  let org1Token = '';
  let org2Token = '';
  let customer1Token = '';
  let customer2Token = '';

  const issueAccessToken = async (userId: number, fallbackRole: UserRole) => {
    const user = await userRepo
      .createQueryBuilder('user')
      .addSelect('user.refreshTokenHash')
      .where('user.id = :userId', { userId })
      .getOneOrFail();

    if (!user.refreshTokenHash) {
      await userRepo.update(userId, {
        refreshTokenHash: 'e2e-temporary-session-hash',
      });
      seededSessionUserIds.push(userId);
    }

    return jwtService.signAsync(
      {
        sub: user.id,
        email: user.email,
        role: user.role ?? fallbackRole,
      },
      { secret: accessSecret, expiresIn: '15m' },
    );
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

    complaintRepo = moduleFixture.get<Repository<EventComplaint>>(
      getRepositoryToken(EventComplaint),
    );
    userRepo = moduleFixture.get<Repository<User>>(getRepositoryToken(User));
    jwtService = moduleFixture.get<JwtService>(JwtService);
    const configService = moduleFixture.get<ConfigService>(ConfigService);
    accessSecret = configService.getOrThrow<string>('JWT_ACCESS_SECRET');

    await complaintRepo.delete({ userId: 5, eventId: 2 });
    await complaintRepo.delete({ userId: 6, eventId: 2 });

    [adminToken, org1Token, org2Token, customer1Token, customer2Token] =
      await Promise.all([
        issueAccessToken(1, UserRole.ADMIN),
        issueAccessToken(2, UserRole.ORGANIZER),
        issueAccessToken(3, UserRole.ORGANIZER),
        issueAccessToken(5, UserRole.CUSTOMER),
        issueAccessToken(6, UserRole.CUSTOMER),
      ]);
  });

  afterAll(async () => {
    if (complaintRepo && createdComplaintIds.length > 0) {
      await complaintRepo.delete(createdComplaintIds);
    }
    if (userRepo && seededSessionUserIds.length > 0) {
      await userRepo.update(seededSessionUserIds, { refreshTokenHash: null });
    }
    if (app) {
      await app.close();
    }
  });

  it('enforces authentication and role-based access across Customer, Organizer, and Admin endpoints', async () => {
    await request(app.getHttpServer())
      .get('/complaints/my/events')
      .expect(401);
    await request(app.getHttpServer()).get('/organizer/complaints').expect(401);
    await request(app.getHttpServer()).get('/admin/complaints').expect(401);

    await request(app.getHttpServer())
      .get('/organizer/complaints')
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/admin/complaints')
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/admin/complaints')
      .set('Authorization', `Bearer ${org2Token}`)
      .expect(403);
  });

  it('runs the full E2E lifecycle: Customer create/update -> Organizer 3-status filter -> Admin PROCESSING -> Customer lock -> Admin RESOLVED', async () => {
    // 1. Self-complaint blocked for Organizer on their own event (org2 owns eventId=2)
    const org2EventsRes = await request(app.getHttpServer())
      .get('/complaints/my/events?page=1&perPage=20')
      .set('Authorization', `Bearer ${org2Token}`)
      .expect(200);
    const org2EventsBody = org2EventsRes.body as {
      data: TestCustomerEventItem[];
    };
    expect(org2EventsBody.data.some((item) => item.eventId === 2)).toBe(false);

    await request(app.getHttpServer())
      .get('/complaints/my/events/2')
      .set('Authorization', `Bearer ${org2Token}`)
      .expect(403);

    // 2. Customer without USED ticket on event 4 is forbidden (403)
    await request(app.getHttpServer())
      .get('/complaints/my/events/4')
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(403);

    // 3. Customer eligible list supports categoryId filter & pagination
    const customerListRes = await request(app.getHttpServer())
      .get('/complaints/my/events?page=1&perPage=5&categoryId=2')
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(200);
    const customerListBody = customerListRes.body as {
      data: TestCustomerEventItem[];
      meta: TestResponseMeta;
    };
    expect(customerListBody.meta.page).toBe(1);
    expect(customerListBody.data.some((item) => item.eventId === 2)).toBe(true);

    // 4. Rejects legacy rating/images fields & invalid target/tiers (400)
    await request(app.getHttpServer())
      .post('/complaints')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        eventId: 2,
        target: ComplaintTarget.ADMIN,
        title: 'Sai schema cũ',
        content: 'Nội dung kiểm tra ValidationPipe.',
        rating: 5,
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/complaints')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        eventId: 2,
        target: ComplaintTarget.ADMIN,
        title: 'Thiếu quyền hạng vé',
        content: 'Nội dung kiểm tra chọn hạng vé.',
        selectedTierIds: [1],
      })
      .expect(400);

    // 5. Customer1 creates BOTH an ORGANIZER complaint AND an ADMIN complaint on Event 2
    const createOrgRes = await request(app.getHttpServer())
      .post('/complaints')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        eventId: 2,
        target: ComplaintTarget.ORGANIZER,
        title: 'E2E Ghế ngồi khu Workshop bị hư',
        content: 'Ghế bị lung lay và khu vực ngồi có mùi ẩm mốc.',
        selectedTierIds: [4],
        imageUrl: 'https://example.com/e2e-seat.jpg',
      })
      .expect(201);

    const orgComplaint = (
      createOrgRes.body as { complaint: TestCustomerComplaint }
    ).complaint;
    createdComplaintIds.push(orgComplaint.id);
    expect(orgComplaint.target).toBe(ComplaintTarget.ORGANIZER);

    const createAdminRes = await request(app.getHttpServer())
      .post('/complaints')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        eventId: 2,
        target: ComplaintTarget.ADMIN,
        title: 'E2E Check-in khu vực Workshop chậm',
        content: 'Xếp hàng 45 phút chưa vào được hội trường chính.',
        selectedTierIds: [4],
        imageUrl: 'https://example.com/e2e-proof.jpg',
      })
      .expect(201);

    const createdComplaint = (
      createAdminRes.body as { complaint: TestCustomerComplaint }
    ).complaint;
    createdComplaintIds.push(createdComplaint.id);

    expect(createdComplaint.target).toBe(ComplaintTarget.ADMIN);
    expect(createdComplaint.status).toBe(ComplaintStatus.PENDING);
    expect(createdComplaint.attendedTiers).toEqual([
      { tierId: 4, tierName: 'Standard Pass' },
    ]);
    expect(createdComplaint.imageUrl).toBe('https://example.com/e2e-proof.jpg');
    expect(createdComplaint.canEdit).toBe(true);

    // 6. Duplicate complaint on same (eventId, target) blocked (409)
    await request(app.getHttpServer())
      .post('/complaints')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        eventId: 2,
        target: ComplaintTarget.ADMIN,
        title: 'Khiếu nại trùng',
        content: 'Gửi lần thứ 2 cho cùng một sự kiện.',
        selectedTierIds: [4],
      })
      .expect(409);

    await request(app.getHttpServer())
      .post('/complaints')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        eventId: 2,
        target: ComplaintTarget.ORGANIZER,
        title: 'Khiếu nại BTC trùng',
        content: 'Gửi lần thứ 2 cho cùng Nhà tổ chức.',
        selectedTierIds: [4],
      })
      .expect(409);

    // 7. IDOR update/delete blocked for another customer (403)
    await request(app.getHttpServer())
      .patch(`/complaints/${createdComplaint.id}`)
      .set('Authorization', `Bearer ${customer2Token}`)
      .send({ title: 'Sửa trộm đơn' })
      .expect(403);

    // 8. Customer1 updates ADMIN complaint title, clears imageUrl (null), and updates snapshot to 2 tiers
    const patchRes = await request(app.getHttpServer())
      .patch(`/complaints/${createdComplaint.id}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        title: 'E2E Đã cập nhật khiếu nại',
        imageUrl: null,
        selectedTierIds: [4, 5],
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

    // 9. Strict channel isolation + Organizer inline reply flow
    // 9a. Organizer (org2) sees ONLY ORGANIZER complaint (NOT ADMIN complaint), org1 sees none
    const orgForeignRes = await request(app.getHttpServer())
      .get('/organizer/complaints?categoryId=2')
      .set('Authorization', `Bearer ${org1Token}`)
      .expect(200);
    const orgForeignBody = orgForeignRes.body as TestOrganizerResponse;
    expect(orgForeignBody.data.some((item) => item.eventId === 2)).toBe(false);

    const orgWrongCategoryRes = await request(app.getHttpServer())
      .get('/organizer/complaints?page=1&perPage=10&categoryId=9999')
      .set('Authorization', `Bearer ${org2Token}`)
      .expect(200);
    expect((orgWrongCategoryRes.body as TestOrganizerResponse).data).toEqual(
      [],
    );

    const orgPendingRes = await request(app.getHttpServer())
      .get(
        '/organizer/complaints?page=1&perPage=10&categoryId=2&handlingStatus=pending',
      )
      .set('Authorization', `Bearer ${org2Token}`)
      .expect(200);
    const orgPendingBody = orgPendingRes.body as TestOrganizerResponse;
    expect(
      orgPendingBody.data.some((item) => item.id === orgComplaint.id),
    ).toBe(true);
    expect(
      orgPendingBody.data.some((item) => item.id === createdComplaint.id),
    ).toBe(false);
    const foundOrgPending = orgPendingBody.data.find(
      (item) => item.id === orgComplaint.id,
    );
    expect(foundOrgPending?.status).toBe(ComplaintStatus.PENDING);
    expect(foundOrgPending?.complainer?.email).toBeUndefined();

    // 9b. Admin cannot view or handle ORGANIZER complaint (404 strict isolation)
    await request(app.getHttpServer())
      .get(`/admin/complaints/${orgComplaint.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
    await request(app.getHttpServer())
      .patch(`/admin/complaints/${orgComplaint.id}/handle`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: ComplaintStatus.RESOLVED, adminReply: 'Can thiệp chéo' })
      .expect(404);

    // 9c. Organizer cannot reply to ADMIN complaint (404) or foreign organizer's complaint (403)
    await request(app.getHttpServer())
      .patch(`/organizer/complaints/${createdComplaint.id}/reply`)
      .set('Authorization', `Bearer ${org2Token}`)
      .send({ reply: 'BTC trả lời chéo đơn Admin' })
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/organizer/complaints/${orgComplaint.id}/reply`)
      .set('Authorization', `Bearer ${org1Token}`)
      .send({ reply: 'BTC khác trả lời' })
      .expect(403);

    // 9d. Organizer replies to ORGANIZER complaint -> RESOLVED + locks both Customer and Organizer edits
    await request(app.getHttpServer())
      .patch(`/organizer/complaints/${orgComplaint.id}/reply`)
      .set('Authorization', `Bearer ${org2Token}`)
      .send({ reply: '   ' })
      .expect(400);

    const orgReplyRes = await request(app.getHttpServer())
      .patch(`/organizer/complaints/${orgComplaint.id}/reply`)
      .set('Authorization', `Bearer ${org2Token}`)
      .send({ reply: 'BTC đã thay ghế mới và xử lý mùi khu Workshop.' })
      .expect(200);
    const repliedOrgBody = orgReplyRes.body as {
      complaint: { status: ComplaintStatus; organizerReply: string | null };
    };
    expect(repliedOrgBody.complaint.status).toBe(ComplaintStatus.RESOLVED);
    expect(repliedOrgBody.complaint.organizerReply).toBe(
      'BTC đã thay ghế mới và xử lý mùi khu Workshop.',
    );

    // Re-reply after RESOLVED is blocked (400), Customer edits locked (403)
    await request(app.getHttpServer())
      .patch(`/organizer/complaints/${orgComplaint.id}/reply`)
      .set('Authorization', `Bearer ${org2Token}`)
      .send({ reply: 'Sửa lại phản hồi' })
      .expect(400);
    await request(app.getHttpServer())
      .patch(`/complaints/${orgComplaint.id}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ title: 'Sửa sau khi BTC phản hồi' })
      .expect(403);

    const orgResolvedRes = await request(app.getHttpServer())
      .get(
        '/organizer/complaints?page=1&perPage=10&categoryId=2&handlingStatus=resolved',
      )
      .set('Authorization', `Bearer ${org2Token}`)
      .expect(200);
    expect(
      (orgResolvedRes.body as TestOrganizerResponse).data.some(
        (item) => item.id === orgComplaint.id,
      ),
    ).toBe(true);

    // 10. Admin detail endpoint (ADMIN channel only) + move complaint to PROCESSING -> Customer ADMIN tab locks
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
    expect(adminDetailBody.complainer?.email).toBe('customer1@gmail.com');
    expect(adminDetailBody.event?.organizer?.email).toBe('org2@gmail.com');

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
      .get('/complaints/my/events/2')
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(200);
    const cusProcessingItem = cusProcessingRes.body as TestCustomerEventItem;
    expect(cusProcessingItem.organizerComplaint?.status).toBe(
      ComplaintStatus.RESOLVED,
    );
    expect(cusProcessingItem.organizerComplaint?.organizerReply).toBe(
      'BTC đã thay ghế mới và xử lý mùi khu Workshop.',
    );
    expect(cusProcessingItem.adminComplaint?.status).toBe(
      ComplaintStatus.PROCESSING,
    );
    expect(cusProcessingItem.adminComplaint?.isLocked).toBe(true);
    expect(cusProcessingItem.adminComplaint?.canEdit).toBe(false);
    expect(cusProcessingItem.adminComplaint?.canDelete).toBe(false);

    await request(app.getHttpServer())
      .patch(`/complaints/${createdComplaint.id}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ title: 'Sửa khi đang xử lý' })
      .expect(403);
    await request(app.getHttpServer())
      .delete(`/complaints/${createdComplaint.id}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(403);

    // 11. Admin RESOLVED requires non-empty adminReply (400)
    await request(app.getHttpServer())
      .patch(`/admin/complaints/${createdComplaint.id}/handle`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: ComplaintStatus.RESOLVED,
        adminReply: '   ',
      })
      .expect(400);

    // 12. Admin resolves -> Customer sees adminReply, Admin list excludes ORGANIZER complaint, RESOLVED immutable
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
        target: ComplaintTarget;
        status: ComplaintStatus;
        adminReply: string | null;
        complainer?: { email?: string };
        handler?: { fullName: string };
      }>;
    };
    expect(adminListBody.summary.totalComplaints).toBeGreaterThanOrEqual(1);
    expect(adminListBody.summary.resolvedCount).toBeGreaterThanOrEqual(1);
    expect(
      adminListBody.data.some((item) => item.id === orgComplaint.id),
    ).toBe(false);
    const foundAdmin = adminListBody.data.find(
      (item) => item.id === createdComplaint.id,
    );
    expect(foundAdmin?.target).toBe(ComplaintTarget.ADMIN);
    expect(foundAdmin?.status).toBe(ComplaintStatus.RESOLVED);
    expect(foundAdmin?.adminReply).toBe(
      'Đã phối hợp cùng BTC hoàn 100% giá trị vé.',
    );
    expect(foundAdmin?.complainer?.email).toBe('customer1@gmail.com');
    expect(foundAdmin?.handler?.fullName).toBeDefined();

    const cusResolvedRes = await request(app.getHttpServer())
      .get('/complaints/my/events/2')
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(200);
    const cusResolvedItem = cusResolvedRes.body as TestCustomerEventItem;
    expect(cusResolvedItem.adminComplaint?.status).toBe(
      ComplaintStatus.RESOLVED,
    );
    expect(cusResolvedItem.adminComplaint?.adminReply).toBe(
      'Đã phối hợp cùng BTC hoàn 100% giá trị vé.',
    );
    expect(cusResolvedItem.adminComplaint?.isLocked).toBe(true);

    // 13. Admin direct resolve from PENDING + Customer delete while PENDING
    const tempCreateRes = await request(app.getHttpServer())
      .post('/complaints')
      .set('Authorization', `Bearer ${customer2Token}`)
      .send({
        eventId: 2,
        target: ComplaintTarget.ADMIN,
        title: 'E2E Test chốt trực tiếp / xóa khi PENDING',
        content: 'Nội dung kiểm tra luồng chốt thẳng hoặc xóa đơn khiếu nại.',
        selectedTierIds: [4],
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

    // Delete flow verified via fresh complaint on Event 3 for customer2
    await complaintRepo.delete({ userId: 6, eventId: 3 });
    const delCreateRes = await request(app.getHttpServer())
      .post('/complaints')
      .set('Authorization', `Bearer ${customer2Token}`)
      .send({
        eventId: 3,
        target: ComplaintTarget.ORGANIZER,
        title: 'E2E Test xóa khi PENDING',
        content: 'Nội dung kiểm tra xóa đơn PENDING.',
        selectedTierIds: [8],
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
      .get('/complaints/my/events/3')
      .set('Authorization', `Bearer ${customer2Token}`)
      .expect(200);
    expect(
      (afterDeleteRes.body as TestCustomerEventItem).hasOrganizerComplaint,
    ).toBe(false);
    expect(
      (afterDeleteRes.body as TestCustomerEventItem).hasAdminComplaint,
    ).toBe(false);
  });
});
