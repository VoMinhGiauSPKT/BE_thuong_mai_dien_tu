import {
  Module,
  type MiddlewareConsumer,
  type NestModule,
} from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import { createObserveModule } from '@nestjs/observe';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { UsersModule } from './users/users.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { EventsModule } from './events/events.module.js';
import { SearchModule } from './search/search.module.js';
import { TicketsModule } from './tickets/tickets.module.js';
import { UploadsModule } from './uploads/uploads.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { PayoutsModule } from './payouts/payouts.module.js';
import { VouchersModule } from './vouchers/vouchers.module.js';
import { CheckInModule } from './check-in/check-in.module.js';
import { ComplaintsModule } from './complaints/complaints.module.js';
import { StaffReportsModule } from './staff-reports/staff-reports.module.js';
import { AnalyticsModule } from './analytics/analytics.module.js';
import { BannersModule } from './banners/banners.module.js';
import { MailModule } from './mail/mail.module.js';
import { DB_MIGRATIONS } from './database/migrations/index.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { RedisModule } from './redis/redis.module.js';
import { MetricsMiddleware } from './observability/metrics.middleware.js';
import { ObservabilityModule } from './observability/observability.module.js';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard.js';
import { RolesGuard } from './common/guards/roles.guard.js';

const { ObserveModule, ObserveInstrument } = createObserveModule();
export { ObserveInstrument };

@Module({
  imports: [
    // 1. Nạp biến môi trường từ .env cho toàn bộ ứng dụng (isGlobal: true)
    ConfigModule.forRoot({
      isGlobal: true,
    }),

    ScheduleModule.forRoot(),
    RedisModule,
    ObservabilityModule,

    // 2. Kết nối MySQL bất đồng bộ sau khi ConfigService đã sẵn sàng
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const useSsl = config.get<string>('DB_SSL') === 'true';
        return {
          type: 'mysql',
          host: config.get<string>('DB_HOST', 'localhost'),
          port: Number(config.get<string>('DB_PORT', '3306')),
          username: config.get<string>('DB_USERNAME', 'root'),
          password: config.get<string>('DB_PASSWORD', ''),
          database: config.get<string>('DB_NAME', 'event_ticketing_db'),
          charset: 'utf8mb4',
          autoLoadEntities: true,
          synchronize: config.get<string>('DB_SYNCHRONIZE') === 'true',
          migrations: DB_MIGRATIONS,
          migrationsRun:
            config.get<string>('DB_MIGRATIONS_RUN', 'true') !== 'false',
          ssl: useSsl
            ? { minVersion: 'TLSv1.2', rejectUnauthorized: true }
            : undefined,
          extra: {
            allowPublicKeyRetrieval: true,
          },
          // logging: true,
        };
      },
    }),

    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'backend',
    }),

    UsersModule,
    AuthModule,
    CategoriesModule,
    EventsModule,
    SearchModule,
    TicketsModule,
    UploadsModule,
    OrdersModule,
    PayoutsModule,
    VouchersModule,
    CheckInModule,
    ComplaintsModule,
    StaffReportsModule,
    AnalyticsModule,
    BannersModule,
    MailModule,
    DashboardModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Đăng ký Global Guard theo đúng thứ tự: xác thực JWT trước -> kiểm tra Role sau
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(MetricsMiddleware).forRoutes('*');
  }
}
