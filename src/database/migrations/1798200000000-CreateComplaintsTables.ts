import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateComplaintsTables1798200000000 implements MigrationInterface {
  name = 'CreateComplaintsTables1798200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`event_complaints\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`user_id\` int NOT NULL,
        \`event_id\` int NOT NULL,
        \`title\` varchar(150) NOT NULL,
        \`content\` text NOT NULL,
        \`image_url\` varchar(500) NULL,
        \`status\` enum ('PENDING', 'PROCESSING', 'RESOLVED') NOT NULL DEFAULT 'PENDING',
        \`resolution_type\` enum ('REFUND', 'VOUCHER_COMPENSATION', 'EXPLANATION', 'REJECTED') NULL,
        \`organizer_reply\` text NULL,
        \`organizer_replied_at\` datetime NULL,
        \`admin_reply\` text NULL,
        \`admin_replied_at\` datetime NULL,
        \`handled_by\` int NULL,
        \`handled_at\` datetime NULL,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        UNIQUE INDEX \`UQ_event_complaints_user_event\` (\`user_id\`, \`event_id\`),
        INDEX \`IDX_event_complaints_event_status_created\` (\`event_id\`, \`status\`, \`created_at\`),
        INDEX \`IDX_event_complaints_user_created\` (\`user_id\`, \`created_at\`),
        INDEX \`IDX_event_complaints_status_created\` (\`status\`, \`created_at\`),
        PRIMARY KEY (\`id\`),
        CONSTRAINT \`FK_event_complaints_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`FK_event_complaints_event\` FOREIGN KEY (\`event_id\`) REFERENCES \`events\`(\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`FK_event_complaints_handled_by\` FOREIGN KEY (\`handled_by\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`complaint_ticket_tiers\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`complaint_id\` int NOT NULL,
        \`ticket_tier_id\` int NULL,
        \`tier_name_snapshot\` varchar(100) NOT NULL,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        UNIQUE INDEX \`UQ_complaint_ticket_tiers_complaint_tier\` (\`complaint_id\`, \`ticket_tier_id\`),
        INDEX \`IDX_complaint_ticket_tiers_ticket_tier_id\` (\`ticket_tier_id\`),
        PRIMARY KEY (\`id\`),
        CONSTRAINT \`FK_complaint_ticket_tiers_complaint\` FOREIGN KEY (\`complaint_id\`) REFERENCES \`event_complaints\`(\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`FK_complaint_ticket_tiers_ticket_tier\` FOREIGN KEY (\`ticket_tier_id\`) REFERENCES \`ticket_tiers\`(\`id\`) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`complaint_ticket_tiers\``);
    await queryRunner.query(`DROP TABLE IF EXISTS \`event_complaints\``);
  }
}
