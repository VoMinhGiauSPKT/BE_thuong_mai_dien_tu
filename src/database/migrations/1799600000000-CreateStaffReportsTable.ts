import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateStaffReportsTable1799600000000
  implements MigrationInterface
{
  name = 'CreateStaffReportsTable1799600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('staff_reports')) {
      return;
    }

    await queryRunner.query(`
      CREATE TABLE \`staff_reports\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`organizer_id\` int NOT NULL,
        \`staff_id\` int NOT NULL,
        \`event_id\` int NOT NULL,
        \`order_id\` int NULL,
        \`order_code_snapshot\` varchar(50) NULL,
        \`note\` text NOT NULL,
        \`image_url\` varchar(500) NULL,
        \`status\` enum ('OPEN', 'IN_PROGRESS', 'RESOLVED') NOT NULL DEFAULT 'OPEN',
        \`organizer_note\` text NULL,
        \`handled_by\` int NULL,
        \`handled_at\` datetime NULL,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        INDEX \`IDX_staff_reports_organizer_status_created\` (\`organizer_id\`, \`status\`, \`created_at\`),
        INDEX \`IDX_staff_reports_staff_created\` (\`staff_id\`, \`created_at\`),
        INDEX \`IDX_staff_reports_event_created\` (\`event_id\`, \`created_at\`),
        INDEX \`IDX_staff_reports_order_id\` (\`order_id\`),
        CONSTRAINT \`FK_staff_reports_organizer\` FOREIGN KEY (\`organizer_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`FK_staff_reports_staff\` FOREIGN KEY (\`staff_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`FK_staff_reports_event\` FOREIGN KEY (\`event_id\`) REFERENCES \`events\`(\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`FK_staff_reports_order\` FOREIGN KEY (\`order_id\`) REFERENCES \`orders\`(\`id\`) ON DELETE SET NULL,
        CONSTRAINT \`FK_staff_reports_handler\` FOREIGN KEY (\`handled_by\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('staff_reports')) {
      await queryRunner.query('DROP TABLE `staff_reports`');
    }
  }
}
