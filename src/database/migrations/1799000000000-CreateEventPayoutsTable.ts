import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateEventPayoutsTable1799000000000
  implements MigrationInterface
{
  name = 'CreateEventPayoutsTable1799000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('event_payouts')) {
      return;
    }

    await queryRunner.query(`
      CREATE TABLE \`event_payouts\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`event_id\` int NOT NULL,
        \`organizer_id\` int NOT NULL,
        \`amount\` decimal(15,2) NOT NULL,
        \`gross_revenue_snapshot\` decimal(15,2) NOT NULL DEFAULT 0.00,
        \`platform_fee_snapshot\` decimal(15,2) NOT NULL DEFAULT 0.00,
        \`transfer_ref\` varchar(100) NOT NULL,
        \`note\` text NULL,
        \`status\` enum ('COMPLETED', 'REVERSED') NOT NULL DEFAULT 'COMPLETED',
        \`paid_by\` int NOT NULL,
        \`paid_at\` datetime NOT NULL,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        INDEX \`IDX_event_payouts_event_status\` (\`event_id\`, \`status\`),
        INDEX \`IDX_event_payouts_organizer_paid_at\` (\`organizer_id\`, \`paid_at\`),
        INDEX \`IDX_event_payouts_status\` (\`status\`),
        CONSTRAINT \`FK_event_payouts_event\` FOREIGN KEY (\`event_id\`) REFERENCES \`events\`(\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_event_payouts_organizer\` FOREIGN KEY (\`organizer_id\`) REFERENCES \`users\`(\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_event_payouts_paid_by\` FOREIGN KEY (\`paid_by\`) REFERENCES \`users\`(\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('event_payouts')) {
      await queryRunner.query(`DROP TABLE \`event_payouts\``);
    }
  }
}
