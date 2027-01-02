import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateBannerAdsTables1799800000000 implements MigrationInterface {
  name = 'CreateBannerAdsTables1799800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('banner_slots'))) {
      await queryRunner.query(`
        CREATE TABLE \`banner_slots\` (
          \`id\` int NOT NULL AUTO_INCREMENT,
          \`slot_number\` int NOT NULL,
          \`label\` varchar(100) NOT NULL,
          \`price_per_week\` decimal(12,2) NOT NULL,
          \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
          UNIQUE INDEX \`IDX_banner_slots_slot_number\` (\`slot_number\`),
          PRIMARY KEY (\`id\`)
        ) ENGINE=InnoDB
      `);

      await queryRunner.query(`
        INSERT INTO \`banner_slots\` (\`slot_number\`, \`label\`, \`price_per_week\`) VALUES
          (1, 'Vị trí 1 (Nổi bật nhất)', 500000.00),
          (2, 'Vị trí 2', 400000.00),
          (3, 'Vị trí 3', 350000.00),
          (4, 'Vị trí 4', 300000.00),
          (5, 'Vị trí 5', 250000.00)
      `);
    }

    if (!(await queryRunner.hasTable('banner_bookings'))) {
      await queryRunner.query(`
        CREATE TABLE \`banner_bookings\` (
          \`id\` int NOT NULL AUTO_INCREMENT,
          \`booking_code\` varchar(32) NOT NULL,
          \`event_id\` int NOT NULL,
          \`organizer_id\` int NOT NULL,
          \`slot_number\` int NOT NULL,
          \`amount\` decimal(12,2) NOT NULL,
          \`start_at\` datetime NOT NULL,
          \`end_at\` datetime NOT NULL,
          \`status\` enum ('PENDING_APPROVAL','PENDING_PAYMENT','ACTIVE','REJECTED','CANCELLED','EXPIRED') NOT NULL DEFAULT 'PENDING_APPROVAL',
          \`payment_expires_at\` datetime NULL,
          \`paid_at\` datetime NULL,
          \`payment_ref\` varchar(100) NULL,
          \`approved_by\` int NULL,
          \`rejection_reason\` text NULL,
          \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
          UNIQUE INDEX \`IDX_banner_bookings_code\` (\`booking_code\`),
          INDEX \`IDX_banner_bookings_event_id\` (\`event_id\`),
          INDEX \`IDX_banner_bookings_organizer_id\` (\`organizer_id\`),
          INDEX \`IDX_banner_bookings_slot_schedule\` (\`slot_number\`, \`status\`, \`start_at\`, \`end_at\`),
          CONSTRAINT \`FK_banner_bookings_event\` FOREIGN KEY (\`event_id\`) REFERENCES \`events\`(\`id\`) ON DELETE CASCADE,
          CONSTRAINT \`FK_banner_bookings_organizer\` FOREIGN KEY (\`organizer_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE,
          CONSTRAINT \`FK_banner_bookings_approver\` FOREIGN KEY (\`approved_by\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL,
          PRIMARY KEY (\`id\`)
        ) ENGINE=InnoDB
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('banner_bookings')) {
      await queryRunner.query(`DROP TABLE \`banner_bookings\``);
    }
    if (await queryRunner.hasTable('banner_slots')) {
      await queryRunner.query(`DROP TABLE \`banner_slots\``);
    }
  }
}
