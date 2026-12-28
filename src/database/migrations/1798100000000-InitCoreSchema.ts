import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InitCoreSchema1798100000000 implements MigrationInterface {
  name = 'InitCoreSchema1798100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`users\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`email\` varchar(255) NOT NULL,
        \`password_hash\` varchar(255) NOT NULL,
        \`full_name\` varchar(150) NOT NULL,
        \`phone\` varchar(20) NULL,
        \`role\` enum('ADMIN','ORGANIZER','STAFF','CUSTOMER') NOT NULL DEFAULT 'CUSTOMER',
        \`organizer_status\` enum('NONE','PENDING','APPROVED','REJECTED') NOT NULL DEFAULT 'NONE',
        \`organization_name\` varchar(200) NULL,
        \`organization_bio\` mediumtext NULL,
        \`organizer_rejection_reason\` text NULL,
        \`parent_organizer_id\` int NULL,
        \`is_active\` tinyint NOT NULL DEFAULT 1,
        \`refresh_token_hash\` varchar(255) NULL,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`IDX_users_email\` (\`email\`),
        KEY \`IDX_users_organizer_status\` (\`organizer_status\`),
        KEY \`FK_users_parent_organizer_id\` (\`parent_organizer_id\`),
        CONSTRAINT \`FK_users_parent_organizer_id\` FOREIGN KEY (\`parent_organizer_id\`) REFERENCES \`users\` (\`id\`) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`categories\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`name\` varchar(100) NOT NULL,
        \`slug\` varchar(120) NOT NULL,
        \`description\` mediumtext NULL,
        \`is_active\` tinyint NOT NULL DEFAULT 1,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`IDX_categories_slug\` (\`slug\`),
        KEY \`IDX_categories_is_active\` (\`is_active\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`events\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`category_id\` int NOT NULL,
        \`organizer_id\` int NOT NULL,
        \`approved_by\` int NULL,
        \`title\` varchar(255) NOT NULL,
        \`slug\` varchar(255) NOT NULL,
        \`banner_url\` varchar(500) NULL,
        \`seat_map_url\` varchar(500) NULL,
        \`description\` mediumtext NOT NULL,
        \`venue_name\` varchar(255) NOT NULL,
        \`address\` text NOT NULL,
        \`city\` varchar(100) NOT NULL,
        \`latitude\` decimal(10,8) NULL,
        \`longitude\` decimal(11,8) NULL,
        \`start_time\` datetime NOT NULL,
        \`end_time\` datetime NOT NULL,
        \`status\` enum('PENDING_APPROVAL','PUBLISHED','REJECTED','COMPLETED') NOT NULL DEFAULT 'PENDING_APPROVAL',
        \`rejection_reason\` text NULL,
        \`view_count\` int NOT NULL DEFAULT 0,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`IDX_events_slug\` (\`slug\`),
        KEY \`IDX_events_category_id\` (\`category_id\`),
        KEY \`IDX_events_organizer_id\` (\`organizer_id\`),
        KEY \`IDX_events_city\` (\`city\`),
        KEY \`IDX_events_status\` (\`status\`),
        KEY \`IDX_events_organizer_status_created\` (\`organizer_id\`, \`status\`, \`created_at\`),
        KEY \`IDX_events_status_start_time\` (\`status\`, \`start_time\`),
        KEY \`FK_events_approved_by\` (\`approved_by\`),
        CONSTRAINT \`FK_events_approved_by\` FOREIGN KEY (\`approved_by\`) REFERENCES \`users\` (\`id\`) ON DELETE SET NULL,
        CONSTRAINT \`FK_events_organizer_id\` FOREIGN KEY (\`organizer_id\`) REFERENCES \`users\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`FK_events_category_id\` FOREIGN KEY (\`category_id\`) REFERENCES \`categories\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`ticket_tiers\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`event_id\` int NOT NULL,
        \`name\` varchar(100) NOT NULL,
        \`price\` decimal(15,2) NOT NULL DEFAULT 0.00,
        \`total_quantity\` int NOT NULL,
        \`sold_quantity\` int NOT NULL DEFAULT 0,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_ticket_tiers_event_name\` (\`event_id\`, \`name\`),
        KEY \`IDX_ticket_tiers_event_id\` (\`event_id\`),
        CONSTRAINT \`FK_ticket_tiers_event_id\` FOREIGN KEY (\`event_id\`) REFERENCES \`events\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`orders\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`order_code\` varchar(50) NOT NULL,
        \`user_id\` int NOT NULL,
        \`event_id\` int NOT NULL,
        \`total_amount\` decimal(15,2) NOT NULL,
        \`platform_fee\` decimal(15,2) NOT NULL DEFAULT 0.00,
        \`organizer_net_amount\` decimal(15,2) NOT NULL DEFAULT 0.00,
        \`status\` enum('PENDING','PAID','CANCELLED','EXPIRED') NOT NULL DEFAULT 'PENDING',
        \`payment_method\` varchar(50) NOT NULL DEFAULT 'MOCK',
        \`payment_ref\` varchar(255) NULL,
        \`paid_at\` datetime NULL,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        \`expires_at\` datetime NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`IDX_orders_order_code\` (\`order_code\`),
        KEY \`IDX_orders_status\` (\`status\`),
        KEY \`IDX_orders_event_status\` (\`event_id\`, \`status\`),
        KEY \`IDX_orders_user_status_created\` (\`user_id\`, \`status\`, \`created_at\`),
        KEY \`IDX_orders_status_expires_at\` (\`status\`, \`expires_at\`),
        CONSTRAINT \`FK_orders_event_id\` FOREIGN KEY (\`event_id\`) REFERENCES \`events\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_orders_user_id\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`order_items\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`order_id\` int NOT NULL,
        \`ticket_tier_id\` int NOT NULL,
        \`tier_name\` varchar(100) NOT NULL,
        \`unit_price\` decimal(15,2) NOT NULL,
        \`quantity\` int NOT NULL,
        \`subtotal\` decimal(15,2) NOT NULL,
        PRIMARY KEY (\`id\`),
        KEY \`IDX_order_items_order_id\` (\`order_id\`),
        KEY \`IDX_order_items_ticket_tier_id\` (\`ticket_tier_id\`),
        CONSTRAINT \`FK_order_items_order_id\` FOREIGN KEY (\`order_id\`) REFERENCES \`orders\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`FK_order_items_ticket_tier_id\` FOREIGN KEY (\`ticket_tier_id\`) REFERENCES \`ticket_tiers\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`tickets\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`order_id\` int NOT NULL,
        \`order_item_id\` int NOT NULL,
        \`event_id\` int NOT NULL,
        \`user_id\` int NOT NULL,
        \`ticket_tier_id\` int NOT NULL,
        \`ticket_code\` varchar(64) NOT NULL,
        \`status\` enum('VALID','USED','CANCELLED') NOT NULL DEFAULT 'VALID',
        \`checked_in_at\` datetime NULL,
        \`checked_in_by\` int NULL,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`IDX_tickets_ticket_code\` (\`ticket_code\`),
        KEY \`IDX_tickets_order_id\` (\`order_id\`),
        KEY \`IDX_tickets_order_item_id\` (\`order_item_id\`),
        KEY \`IDX_tickets_event_id\` (\`event_id\`),
        KEY \`IDX_tickets_ticket_tier_id\` (\`ticket_tier_id\`),
        KEY \`IDX_tickets_status\` (\`status\`),
        KEY \`IDX_tickets_user_event\` (\`user_id\`, \`event_id\`),
        KEY \`FK_tickets_checked_in_by\` (\`checked_in_by\`),
        CONSTRAINT \`FK_tickets_checked_in_by\` FOREIGN KEY (\`checked_in_by\`) REFERENCES \`users\` (\`id\`) ON DELETE SET NULL,
        CONSTRAINT \`FK_tickets_user_id\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_tickets_event_id\` FOREIGN KEY (\`event_id\`) REFERENCES \`events\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_tickets_order_id\` FOREIGN KEY (\`order_id\`) REFERENCES \`orders\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_tickets_ticket_tier_id\` FOREIGN KEY (\`ticket_tier_id\`) REFERENCES \`ticket_tiers\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_tickets_order_item_id\` FOREIGN KEY (\`order_item_id\`) REFERENCES \`order_items\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`security_logs\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`event_type\` enum('LOGIN_FAILED','ORDER_CANCELLED','SUSPICIOUS_CANCEL_SPIKE','PAYMENT_FAILED','CHECKIN_DUPLICATE','CHECKIN_INVALID') NOT NULL,
        \`severity\` enum('INFO','WARNING','CRITICAL') NOT NULL DEFAULT 'INFO',
        \`user_id\` int NULL,
        \`actor_email\` varchar(255) NULL,
        \`target_code\` varchar(100) NULL,
        \`ip_address\` varchar(64) NULL,
        \`detail\` text NOT NULL,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        KEY \`idx_security_logs_event_type\` (\`event_type\`),
        KEY \`idx_security_logs_created_at\` (\`created_at\`),
        KEY \`idx_security_logs_severity_created\` (\`severity\`, \`created_at\`),
        KEY \`idx_security_logs_type_created\` (\`event_type\`, \`created_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`security_logs\``);
    await queryRunner.query(`DROP TABLE IF EXISTS \`tickets\``);
    await queryRunner.query(`DROP TABLE IF EXISTS \`order_items\``);
    await queryRunner.query(`DROP TABLE IF EXISTS \`orders\``);
    await queryRunner.query(`DROP TABLE IF EXISTS \`ticket_tiers\``);
    await queryRunner.query(`DROP TABLE IF EXISTS \`events\``);
    await queryRunner.query(`DROP TABLE IF EXISTS \`categories\``);
    await queryRunner.query(`DROP TABLE IF EXISTS \`users\``);
  }
}
