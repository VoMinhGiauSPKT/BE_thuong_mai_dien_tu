import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type EntityManager } from 'typeorm';
import {
  MS_PER_DAY,
  PAYOUT_DELAY_DAYS,
} from '../common/constants/platform.constants.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import { paginateArray } from '../common/utils/query.util.js';
import { EventComplaint } from '../complaints/entities/event-complaint.entity.js';
import { ComplaintStatus } from '../complaints/enums/complaint-status.enum.js';
import { Event } from '../events/entities/event.entity.js';
import { EventStatus } from '../events/enums/event-status.enum.js';
import { NotificationMailService } from '../mail/services/notification-mail.service.js';
import { Order } from '../orders/entities/order.entity.js';
import { OrderStatus } from '../orders/enums/order-status.enum.js';
import { GetAdminPayoutsQueryDto } from './dto/get-admin-payouts-query.dto.js';
import { CreatePayoutDto } from './dto/create-payout.dto.js';
import { EventPayout } from './entities/event-payout.entity.js';
import { EventPayoutStatus } from './enums/event-payout-status.enum.js';

const ELIGIBLE_EVENT_STATUSES = [EventStatus.PUBLISHED, EventStatus.COMPLETED];
const OPEN_COMPLAINT_STATUSES = [
  ComplaintStatus.PENDING,
  ComplaintStatus.PROCESSING,
];

@Injectable()
export class PayoutsService {
  constructor(
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    @InjectRepository(EventPayout)
    private readonly payoutRepo: Repository<EventPayout>,
    @InjectRepository(EventComplaint)
    private readonly complaintRepo: Repository<EventComplaint>,
    private readonly notificationMailService: NotificationMailService,
  ) {}

  private computeDueInfo(endTime: Date, nowMs: number) {
    const payoutDueAt = new Date(
      endTime.getTime() + PAYOUT_DELAY_DAYS * MS_PER_DAY,
    );
    return {
      payoutDueAt,
      isDue: payoutDueAt.getTime() <= nowMs,
    };
  }

  private async getEventFinancials(
    eventId: number,
    manager?: EntityManager,
  ): Promise<{
    totalRevenue: number;
    platformFee: number;
    netPayout: number;
    paidOrdersCount: number;
    paidOutAmount: number;
    remainingAmount: number;
    openComplaintsCount: number;
  }> {
    const orderRepo = manager ? manager.getRepository(Order) : this.orderRepo;
    const payoutRepo = manager
      ? manager.getRepository(EventPayout)
      : this.payoutRepo;
    const complaintRepo = manager
      ? manager.getRepository(EventComplaint)
      : this.complaintRepo;

    const [orderAgg, payoutAgg, openComplaintsCount] = await Promise.all([
      orderRepo
        .createQueryBuilder('order')
        .where('order.eventId = :eventId', { eventId })
        .andWhere('order.status = :paid', { paid: OrderStatus.PAID })
        .select([
          'COUNT(order.id) AS paidOrdersCount',
          'COALESCE(SUM(order.totalAmount), 0) AS totalRevenue',
          'COALESCE(SUM(order.platformFee), 0) AS platformFee',
          'COALESCE(SUM(order.organizerNetAmount), 0) AS netPayout',
        ])
        .getRawOne<{
          paidOrdersCount: string;
          totalRevenue: string;
          platformFee: string;
          netPayout: string;
        }>(),
      payoutRepo
        .createQueryBuilder('payout')
        .where('payout.eventId = :eventId', { eventId })
        .andWhere('payout.status = :completed', {
          completed: EventPayoutStatus.COMPLETED,
        })
        .select('COALESCE(SUM(payout.amount), 0)', 'paidOutAmount')
        .getRawOne<{ paidOutAmount: string }>(),
      complaintRepo
        .createQueryBuilder('complaint')
        .where('complaint.eventId = :eventId', { eventId })
        .andWhere('complaint.status IN (:...openStatuses)', {
          openStatuses: OPEN_COMPLAINT_STATUSES,
        })
        .getCount(),
    ]);

    const totalRevenue = Number(orderAgg?.totalRevenue ?? 0);
    const platformFee = Number(orderAgg?.platformFee ?? 0);
    const netPayout = Number(orderAgg?.netPayout ?? 0);
    const paidOutAmount = Number(payoutAgg?.paidOutAmount ?? 0);
    const remainingAmount = Math.max(
      0,
      Number((netPayout - paidOutAmount).toFixed(2)),
    );

    return {
      totalRevenue,
      platformFee,
      netPayout,
      paidOrdersCount: Number(orderAgg?.paidOrdersCount ?? 0),
      paidOutAmount,
      remainingAmount,
      openComplaintsCount,
    };
  }

  async getAdminPayouts(query: GetAdminPayoutsQueryDto) {
    const activeTab = query.tab ?? 'DUE';
    const page = query.page ?? 1;
    const perPage = query.perPage ?? 10;
    const nowMs = Date.now();

    const events = await this.eventRepo
      .createQueryBuilder('event')
      .innerJoin('event.organizer', 'organizer')
      .leftJoin('event.category', 'category')
      .select([
        'event.id',
        'event.title',
        'event.city',
        'event.startTime',
        'event.endTime',
        'event.status',
        'event.organizerId',
        'organizer.id',
        'organizer.fullName',
        'organizer.organizationName',
        'organizer.email',
        'category.id',
        'category.name',
      ])
      .where('event.status IN (:...statuses)', {
        statuses: ELIGIBLE_EVENT_STATUSES,
      })
      .orderBy('event.endTime', 'ASC')
      .getMany();

    if (events.length === 0) {
      return {
        kpis: {
          holdingAmount: 0,
          dueAmount: 0,
          totalPaidOut: 0,
          notDueCount: 0,
          dueCount: 0,
          paidCount: 0,
        },
        data: [],
        meta: { total: 0, page, perPage, pageCount: 1 },
      };
    }

    const eventIds = events.map((e) => e.id);
    const [orderRows, payoutRows, complaintRows] = await Promise.all([
      this.orderRepo
        .createQueryBuilder('order')
        .select('order.eventId', 'eventId')
        .addSelect('COUNT(order.id)', 'paidOrdersCount')
        .addSelect('COALESCE(SUM(order.totalAmount), 0)', 'totalRevenue')
        .addSelect('COALESCE(SUM(order.platformFee), 0)', 'platformFee')
        .addSelect('COALESCE(SUM(order.organizerNetAmount), 0)', 'netPayout')
        .where('order.eventId IN (:...eventIds)', { eventIds })
        .andWhere('order.status = :paid', { paid: OrderStatus.PAID })
        .groupBy('order.eventId')
        .getRawMany<{
          eventId: string;
          paidOrdersCount: string;
          totalRevenue: string;
          platformFee: string;
          netPayout: string;
        }>(),
      this.payoutRepo
        .createQueryBuilder('payout')
        .select('payout.eventId', 'eventId')
        .addSelect('COALESCE(SUM(payout.amount), 0)', 'paidOutAmount')
        .addSelect('COUNT(payout.id)', 'payoutsCount')
        .addSelect('MAX(payout.paidAt)', 'lastPaidAt')
        .where('payout.eventId IN (:...eventIds)', { eventIds })
        .andWhere('payout.status = :completed', {
          completed: EventPayoutStatus.COMPLETED,
        })
        .groupBy('payout.eventId')
        .getRawMany<{
          eventId: string;
          paidOutAmount: string;
          payoutsCount: string;
          lastPaidAt: string | null;
        }>(),
      this.complaintRepo
        .createQueryBuilder('complaint')
        .select('complaint.eventId', 'eventId')
        .addSelect('COUNT(complaint.id)', 'openCount')
        .where('complaint.eventId IN (:...eventIds)', { eventIds })
        .andWhere('complaint.status IN (:...openStatuses)', {
          openStatuses: OPEN_COMPLAINT_STATUSES,
        })
        .groupBy('complaint.eventId')
        .getRawMany<{ eventId: string; openCount: string }>(),
    ]);

    const orderMap = new Map(orderRows.map((r) => [Number(r.eventId), r]));
    const payoutMap = new Map(payoutRows.map((r) => [Number(r.eventId), r]));
    const complaintMap = new Map(
      complaintRows.map((r) => [Number(r.eventId), Number(r.openCount)]),
    );

    let holdingAmount = 0;
    let dueAmount = 0;
    let totalPaidOut = 0;
    let notDueCount = 0;
    let dueCount = 0;
    let paidCount = 0;

    const searchLower = query.search?.trim().toLowerCase() ?? '';
    const enriched = events
      .map((ev) => {
        const ord = orderMap.get(ev.id);
        const pay = payoutMap.get(ev.id);
        const totalRevenue = Number(ord?.totalRevenue ?? 0);
        const platformFee = Number(ord?.platformFee ?? 0);
        const netPayout = Number(ord?.netPayout ?? 0);
        const paidOrdersCount = Number(ord?.paidOrdersCount ?? 0);
        const paidOutAmount = Number(pay?.paidOutAmount ?? 0);
        const payoutsCount = Number(pay?.payoutsCount ?? 0);
        const remainingAmount = Math.max(
          0,
          Number((netPayout - paidOutAmount).toFixed(2)),
        );
        const openComplaintsCount = complaintMap.get(ev.id) ?? 0;
        const { payoutDueAt, isDue } = this.computeDueInfo(ev.endTime, nowMs);

        if (netPayout <= 0 && paidOutAmount <= 0) {
          return null;
        }

        let bucket: 'NOT_DUE' | 'DUE' | 'PAID';
        if (remainingAmount === 0 && paidOutAmount > 0) {
          bucket = 'PAID';
          paidCount += 1;
        } else if (isDue) {
          bucket = 'DUE';
          dueCount += 1;
          dueAmount += remainingAmount;
        } else {
          bucket = 'NOT_DUE';
          notDueCount += 1;
          holdingAmount += remainingAmount;
        }
        totalPaidOut += paidOutAmount;

        return {
          eventId: ev.id,
          title: ev.title,
          city: ev.city,
          status: ev.status,
          categoryName: ev.category?.name ?? '',
          organizerId: ev.organizerId,
          organizerName:
            ev.organizer?.organizationName || ev.organizer?.fullName || '',
          organizerEmail: ev.organizer?.email ?? '',
          startTime: ev.startTime,
          endTime: ev.endTime,
          payoutDueAt,
          isDue,
          bucket,
          paidOrdersCount,
          totalRevenue,
          platformFee,
          netPayout,
          paidOutAmount,
          remainingAmount,
          payoutsCount,
          lastPaidAt: pay?.lastPaidAt ?? null,
          openComplaintsCount,
          canPayout:
            isDue && remainingAmount > 0 && openComplaintsCount === 0,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    const filtered = enriched.filter((item) => {
      if (item.bucket !== activeTab) return false;
      if (!searchLower) return true;
      return (
        item.title.toLowerCase().includes(searchLower) ||
        item.organizerName.toLowerCase().includes(searchLower) ||
        item.organizerEmail.toLowerCase().includes(searchLower)
      );
    });

    const paged = paginateArray(filtered, page, perPage);

    return {
      kpis: {
        holdingAmount: Number(holdingAmount.toFixed(2)),
        dueAmount: Number(dueAmount.toFixed(2)),
        totalPaidOut: Number(totalPaidOut.toFixed(2)),
        notDueCount,
        dueCount,
        paidCount,
      },
      data: paged.data,
      meta: paged.meta,
    };
  }

  async createPayout(eventId: number, adminId: number, dto: CreatePayoutDto) {
    const now = new Date();

    const result = await this.eventRepo.manager.transaction(async (manager) => {
      const event = await manager.findOne(Event, {
        where: { id: eventId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!event) {
        throw new NotFoundException('Không tìm thấy sự kiện');
      }
      if (!ELIGIBLE_EVENT_STATUSES.includes(event.status)) {
        throw new BadRequestException(
          'Chỉ có thể giải ngân cho sự kiện đã được phê duyệt hoặc đã kết thúc',
        );
      }

      const { payoutDueAt, isDue } = this.computeDueInfo(
        event.endTime,
        now.getTime(),
      );
      if (!isDue) {
        throw new BadRequestException(
          `Sự kiện chưa đến ngày giải ngân (sau ${PAYOUT_DELAY_DAYS} ngày kể từ khi kết thúc, từ ${payoutDueAt.toLocaleDateString('vi-VN')})`,
        );
      }

      const financials = await this.getEventFinancials(event.id, manager);
      if (financials.openComplaintsCount > 0) {
        throw new BadRequestException(
          `Sự kiện đang có ${financials.openComplaintsCount} khiếu nại chưa xử lý, vui lòng giải quyết trước khi giải ngân`,
        );
      }

      if (financials.paidOutAmount > 0) {
        throw new BadRequestException('Sự kiện này đã được giải ngân');
      }

      if (financials.netPayout <= 0) {
        throw new BadRequestException(
          'Sự kiện chưa phát sinh doanh thu để giải ngân',
        );
      }

      const amount = financials.netPayout;

      const payoutEntity = manager.create(EventPayout, {
        eventId: event.id,
        organizerId: event.organizerId,
        amount,
        grossRevenueSnapshot: financials.totalRevenue,
        platformFeeSnapshot: financials.platformFee,
        transferRef: dto.transferRef.trim(),
        proofImageUrl: dto.proofImageUrl,
        note: dto.note ?? null,
        status: EventPayoutStatus.COMPLETED,
        paidBy: adminId,
        paidAt: now,
      });

      const saved = await manager.save(EventPayout, payoutEntity);

      return {
        payout: saved,
        summary: {
          ...financials,
          paidOutAmount: amount,
          remainingAmount: 0,
        },
      };
    });

    void this.notificationMailService.sendPayoutCompletedEmail(
      result.payout.id,
    );

    return {
      message: 'Đã ghi nhận giải ngân thành công',
      ...result,
    };
  }

  async getEventPayoutHistory(
    eventId: number,
    requesterId: number,
    requesterRole: UserRole,
  ) {
    const event = await this.eventRepo
      .createQueryBuilder('event')
      .leftJoin('event.organizer', 'organizer')
      .select([
        'event.id',
        'event.title',
        'event.city',
        'event.organizerId',
        'event.startTime',
        'event.endTime',
        'event.status',
        'organizer.id',
        'organizer.fullName',
        'organizer.organizationName',
        'organizer.email',
      ])
      .where('event.id = :eventId', { eventId })
      .getOne();
    if (!event) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }
    if (
      requesterRole !== UserRole.ADMIN &&
      event.organizerId !== requesterId
    ) {
      throw new ForbiddenException(
        'Bạn không có quyền xem lịch sử giải ngân của sự kiện này',
      );
    }

    const nowMs = Date.now();
    const { payoutDueAt, isDue } = this.computeDueInfo(event.endTime, nowMs);
    const [financials, payouts] = await Promise.all([
      this.getEventFinancials(eventId),
      this.payoutRepo
        .createQueryBuilder('payout')
        .leftJoin('payout.payer', 'payer')
        .addSelect(['payer.id', 'payer.fullName', 'payer.email'])
        .where('payout.eventId = :eventId', { eventId })
        .orderBy('payout.paidAt', 'DESC')
        .addOrderBy('payout.id', 'DESC')
        .getMany(),
    ]);

    let payoutState: 'NO_REVENUE' | 'NOT_DUE' | 'DUE' | 'PAID';
    if (financials.netPayout <= 0 && financials.paidOutAmount <= 0) {
      payoutState = 'NO_REVENUE';
    } else if (financials.paidOutAmount > 0) {
      payoutState = 'PAID';
    } else if (isDue) {
      payoutState = 'DUE';
    } else {
      payoutState = 'NOT_DUE';
    }

    return {
      event: {
        id: event.id,
        title: event.title,
        city: event.city,
        organizerId: event.organizerId,
        organizerName:
          event.organizer?.organizationName || event.organizer?.fullName || '',
        organizerEmail: event.organizer?.email ?? '',
        startTime: event.startTime,
        endTime: event.endTime,
        status: event.status,
      },
      summary: {
        ...financials,
        payoutDueAt,
        isDue,
        payoutState,
      },
      payouts,
    };
  }
}
