import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateVouchersTablesAndOrderColumns1798900000000 implements MigrationInterface {
  name = 'CreateVouchersTablesAndOrderColumns1798900000000';

  private async getColumnType(
    queryRunner: QueryRunner,
    tableName: string,
    columnName: string,
  ): Promise<string | null> {
    const rows: unknown = await queryRunner.query(
      `SELECT COLUMN_TYPE AS columnType FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
      [tableName, columnName],
    );
    if (!Array.isArray(rows) || rows.length === 0) {
      return null;
    }
    const first = rows[0] as { columnType?: unknown; COLUMN_TYPE?: unknown };
    const value = first.columnType ?? first.COLUMN_TYPE;
    return typeof value === 'string' ? value : null;
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`vouchers\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`code\` varchar(50) NOT NULL,
        \`name\` varchar(255) NOT NULL,
        \`issuer_type\` enum ('PLATFORM', 'ORGANIZER') NOT NULL,
        \`organizer_id\` int NULL,
        \`event_id\` int NULL,
        \`category_id\` int NULL,
        \`discount_type\` enum ('PERCENT', 'FIXED_AMOUNT') NOT NULL,
        \`discount_value\` decimal(15,2) NOT NULL,
        \`max_discount_amount\` decimal(15,2) NULL,
        \`min_order_amount\` decimal(15,2) NOT NULL DEFAULT 0.00,
        \`usage_limit\` int NOT NULL,
        \`used_count\` int NOT NULL DEFAULT 0,
        \`per_user_limit\` int NOT NULL DEFAULT 1,
        \`visibility\` enum ('PUBLIC', 'PRIVATE') NOT NULL DEFAULT 'PUBLIC',
        \`status\` enum ('PENDING_APPROVAL', 'ACTIVE', 'PAUSED', 'REJECTED', 'LOCKED_BY_ADMIN') NOT NULL DEFAULT 'ACTIVE',
        \`rejection_reason\` varchar(500) NULL,
        \`pause_reason\` varchar(500) NULL,
        \`paused_by_id\` int NULL,
        \`start_at\` datetime NOT NULL,
        \`end_at\` datetime NOT NULL,
        \`created_by_id\` int NOT NULL,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        UNIQUE INDEX \`UQ_vouchers_code\` (\`code\`),
        INDEX \`IDX_vouchers_issuer_status\` (\`issuer_type\`, \`status\`),
        INDEX \`IDX_vouchers_organizer_status\` (\`organizer_id\`, \`status\`),
        INDEX \`IDX_vouchers_event_status\` (\`event_id\`, \`status\`),
        INDEX \`IDX_vouchers_start_end\` (\`start_at\`, \`end_at\`),
        INDEX \`IDX_vouchers_category_id\` (\`category_id\`),
        INDEX \`IDX_vouchers_paused_by_id\` (\`paused_by_id\`),
        INDEX \`IDX_vouchers_created_by_id\` (\`created_by_id\`),
        CONSTRAINT \`FK_vouchers_organizer_id\` FOREIGN KEY (\`organizer_id\`) REFERENCES \`users\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_vouchers_event_id\` FOREIGN KEY (\`event_id\`) REFERENCES \`events\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`FK_vouchers_category_id\` FOREIGN KEY (\`category_id\`) REFERENCES \`categories\` (\`id\`) ON DELETE SET NULL,
        CONSTRAINT \`FK_vouchers_paused_by_id\` FOREIGN KEY (\`paused_by_id\`) REFERENCES \`users\` (\`id\`) ON DELETE SET NULL,
        CONSTRAINT \`FK_vouchers_created_by_id\` FOREIGN KEY (\`created_by_id\`) REFERENCES \`users\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`voucher_codes\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`voucher_id\` int NOT NULL,
        \`code\` varchar(64) NOT NULL,
        \`status\` enum ('AVAILABLE', 'RESERVED', 'USED') NOT NULL DEFAULT 'AVAILABLE',
        \`order_id\` int NULL,
        \`user_id\` int NULL,
        \`issuer_type\` enum ('PLATFORM', 'ORGANIZER') NOT NULL,
        \`discount_amount\` decimal(15,2) NOT NULL DEFAULT 0.00,
        \`reserved_at\` datetime NULL,
        \`used_at\` datetime NULL,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        UNIQUE INDEX \`UQ_voucher_codes_code\` (\`code\`),
        UNIQUE INDEX \`UQ_voucher_codes_order_id\` (\`order_id\`),
        INDEX \`IDX_voucher_codes_voucher_status\` (\`voucher_id\`, \`status\`),
        INDEX \`IDX_voucher_codes_voucher_user_status\` (\`voucher_id\`, \`user_id\`, \`status\`),
        INDEX \`IDX_voucher_codes_user_id\` (\`user_id\`),
        CONSTRAINT \`FK_voucher_codes_voucher_id\` FOREIGN KEY (\`voucher_id\`) REFERENCES \`vouchers\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`FK_voucher_codes_order_id\` FOREIGN KEY (\`order_id\`) REFERENCES \`orders\` (\`id\`) ON DELETE SET NULL,
        CONSTRAINT \`FK_voucher_codes_user_id\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const addedSubtotal = !(await queryRunner.hasColumn(
      'orders',
      'subtotal_amount',
    ));
    if (addedSubtotal) {
      await queryRunner.query(
        `ALTER TABLE \`orders\` ADD COLUMN \`subtotal_amount\` decimal(15,2) NOT NULL DEFAULT 0.00 AFTER \`event_id\``,
      );
    }

    if (!(await queryRunner.hasColumn('orders', 'organizer_discount_amount'))) {
      await queryRunner.query(
        `ALTER TABLE \`orders\` ADD COLUMN \`organizer_discount_amount\` decimal(15,2) NOT NULL DEFAULT 0.00 AFTER \`subtotal_amount\``,
      );
    }

    if (!(await queryRunner.hasColumn('orders', 'platform_discount_amount'))) {
      await queryRunner.query(
        `ALTER TABLE \`orders\` ADD COLUMN \`platform_discount_amount\` decimal(15,2) NOT NULL DEFAULT 0.00 AFTER \`organizer_discount_amount\``,
      );
    }

    if (!(await queryRunner.hasColumn('orders', 'voucher_code'))) {
      await queryRunner.query(
        `ALTER TABLE \`orders\` ADD COLUMN \`voucher_code\` varchar(50) NULL AFTER \`platform_discount_amount\``,
      );
    }

    if (addedSubtotal) {
      await queryRunner.query(
        `UPDATE \`orders\` SET \`subtotal_amount\` = \`total_amount\` WHERE \`subtotal_amount\` = 0 AND \`total_amount\` > 0 AND \`organizer_discount_amount\` = 0 AND \`platform_discount_amount\` = 0`,
      );
    }

    const secEventType = await this.getColumnType(
      queryRunner,
      'security_logs',
      'event_type',
    );
    if (secEventType && !secEventType.includes('VOUCHER_ABUSE')) {
      await queryRunner.query(
        `ALTER TABLE \`security_logs\` MODIFY COLUMN \`event_type\` enum('LOGIN_FAILED','ORDER_CANCELLED','SUSPICIOUS_CANCEL_SPIKE','PAYMENT_FAILED','CHECKIN_DUPLICATE','CHECKIN_INVALID','VOUCHER_ABUSE') NOT NULL`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`voucher_codes\``);
    await queryRunner.query(`DROP TABLE IF EXISTS \`vouchers\``);

    if (await queryRunner.hasColumn('orders', 'voucher_code')) {
      await queryRunner.dropColumn('orders', 'voucher_code');
    }
    if (await queryRunner.hasColumn('orders', 'platform_discount_amount')) {
      await queryRunner.dropColumn('orders', 'platform_discount_amount');
    }
    if (await queryRunner.hasColumn('orders', 'organizer_discount_amount')) {
      await queryRunner.dropColumn('orders', 'organizer_discount_amount');
    }
    if (await queryRunner.hasColumn('orders', 'subtotal_amount')) {
      await queryRunner.dropColumn('orders', 'subtotal_amount');
    }
  }
}
