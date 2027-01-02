import 'dotenv/config';
import { DataSource } from 'typeorm';
import { TrackingEvent } from '../analytics/entities/tracking-event.entity.js';
import { TrafficVisit } from '../analytics/entities/traffic-visit.entity.js';
import { BannerBooking } from '../banners/entities/banner-booking.entity.js';
import { BannerSlot } from '../banners/entities/banner-slot.entity.js';
import { Category } from '../categories/entities/category.entity.js';
import { ComplaintTicketTier } from '../complaints/entities/complaint-ticket-tier.entity.js';
import { EventComplaint } from '../complaints/entities/event-complaint.entity.js';
import { SecurityLog } from '../security-logs/entities/security-log.entity.js';
import { Event } from '../events/entities/event.entity.js';
import { OrderItem } from '../orders/entities/order-item.entity.js';
import { Order } from '../orders/entities/order.entity.js';
import { EventPayout } from '../payouts/entities/event-payout.entity.js';
import { TicketTier } from '../tickets/entities/ticket-tier.entity.js';
import { Ticket } from '../tickets/entities/ticket.entity.js';
import { User } from '../users/entities/user.entity.js';
import { VoucherCode } from '../vouchers/entities/voucher-code.entity.js';
import { Voucher } from '../vouchers/entities/voucher.entity.js';
import { DB_MIGRATIONS } from './migrations/index.js';

const AppDataSource = new DataSource({
  type: 'mysql',
  host: process.env.DB_HOST ?? 'localhost',
  port: Number(process.env.DB_PORT ?? '3306'),
  username: process.env.DB_USERNAME ?? 'root',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_NAME ?? 'event_ticketing_db',
  charset: 'utf8mb4',
  synchronize: false,
  entities: [
    User,
    Category,
    Event,
    TicketTier,
    Order,
    OrderItem,
    Ticket,
    SecurityLog,
    EventComplaint,
    ComplaintTicketTier,
    Voucher,
    VoucherCode,
    EventPayout,
    TrafficVisit,
    TrackingEvent,
    BannerSlot,
    BannerBooking,
  ],
  migrations: DB_MIGRATIONS,
  ssl:
    process.env.DB_SSL === 'true'
      ? { minVersion: 'TLSv1.2', rejectUnauthorized: true }
      : undefined,
  extra: {
    allowPublicKeyRetrieval: true,
  },
});

export default AppDataSource;
