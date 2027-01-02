import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddStaffReportMultiOrdersAndAssignments1799700000000
  implements MigrationInterface
{
  name = 'AddStaffReportMultiOrdersAndAssignments1799700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('staff_event_assignments'))) {
      await queryRunner.query(`
        CREATE TABLE \`staff_event_assignments\` (
          \`id\` int NOT NULL AUTO_INCREMENT,
          \`organizer_id\` int NOT NULL,
          \`staff_id\` int NOT NULL,
          \`event_id\` int NOT NULL,
          \`assigned_by\` int NULL,
          \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          PRIMARY KEY (\`id\`),
          UNIQUE INDEX \`UQ_staff_event_assignments_staff_event\` (\`staff_id\`, \`event_id\`),
          INDEX \`IDX_staff_event_assignments_org_staff\` (\`organizer_id\`, \`staff_id\`),
          INDEX \`IDX_staff_event_assignments_event\` (\`event_id\`),
          CONSTRAINT \`FK_staff_event_assignments_org\` FOREIGN KEY (\`organizer_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE,
          CONSTRAINT \`FK_staff_event_assignments_staff\` FOREIGN KEY (\`staff_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE,
          CONSTRAINT \`FK_staff_event_assignments_event\` FOREIGN KEY (\`event_id\`) REFERENCES \`events\`(\`id\`) ON DELETE CASCADE,
          CONSTRAINT \`FK_staff_event_assignments_assigner\` FOREIGN KEY (\`assigned_by\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    if (!(await queryRunner.hasTable('staff_report_orders'))) {
      await queryRunner.query(`
        CREATE TABLE \`staff_report_orders\` (
          \`id\` int NOT NULL AUTO_INCREMENT,
          \`report_id\` int NOT NULL,
          \`order_id\` int NULL,
          \`order_code_snapshot\` varchar(50) NOT NULL,
          PRIMARY KEY (\`id\`),
          UNIQUE INDEX \`UQ_staff_report_orders_report_order\` (\`report_id\`, \`order_id\`),
          INDEX \`IDX_staff_report_orders_report\` (\`report_id\`),
          INDEX \`IDX_staff_report_orders_order\` (\`order_id\`),
          CONSTRAINT \`FK_staff_report_orders_report\` FOREIGN KEY (\`report_id\`) REFERENCES \`staff_reports\`(\`id\`) ON DELETE CASCADE,
          CONSTRAINT \`FK_staff_report_orders_order\` FOREIGN KEY (\`order_id\`) REFERENCES \`orders\`(\`id\`) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    if (
      (await queryRunner.hasTable('staff_reports')) &&
      (await queryRunner.hasColumn('staff_reports', 'order_id')) &&
      (await queryRunner.hasColumn('staff_reports', 'order_code_snapshot'))
    ) {
      await queryRunner.query(`
        INSERT IGNORE INTO \`staff_report_orders\` (\`report_id\`, \`order_id\`, \`order_code_snapshot\`)
        SELECT \`id\`, \`order_id\`, \`order_code_snapshot\`
        FROM \`staff_reports\`
        WHERE \`order_id\` IS NOT NULL AND \`order_code_snapshot\` IS NOT NULL
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('staff_report_orders')) {
      await queryRunner.query('DROP TABLE `staff_report_orders`');
    }
    if (await queryRunner.hasTable('staff_event_assignments')) {
      await queryRunner.query('DROP TABLE `staff_event_assignments`');
    }
  }
}
