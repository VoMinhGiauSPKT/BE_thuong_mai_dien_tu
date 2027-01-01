import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddEventTrackingAndOrderAttribution1799400000000
  implements MigrationInterface
{
  name = 'AddEventTrackingAndOrderAttribution1799400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('tracking_events'))) {
      await queryRunner.query(`
        CREATE TABLE \`tracking_events\` (
          \`id\` int NOT NULL AUTO_INCREMENT,
          \`event_id\` int NULL,
          \`ticket_tier_id\` int NULL,
          \`order_id\` int NULL,
          \`event_name\` enum ('VIEW_EVENT', 'CLICK_CTA', 'ADD_TO_CART', 'APPLY_VOUCHER', 'BEGIN_CHECKOUT', 'PURCHASE') NOT NULL,
          \`source\` enum ('FACEBOOK', 'TIKTOK', 'INSTAGRAM', 'YOUTUBE', 'ZALO', 'GOOGLE', 'DIRECT', 'OTHER') NOT NULL DEFAULT 'DIRECT',
          \`utm_source\` varchar(100) NULL,
          \`utm_medium\` varchar(100) NULL,
          \`utm_campaign\` varchar(150) NULL,
          \`element_key\` varchar(80) NULL,
          \`session_key\` varchar(80) NULL,
          \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          PRIMARY KEY (\`id\`),
          INDEX \`IDX_tracking_events_name_created\` (\`event_name\`, \`created_at\`),
          INDEX \`IDX_tracking_events_event_name_created\` (\`event_id\`, \`event_name\`, \`created_at\`),
          INDEX \`IDX_tracking_events_source_name_created\` (\`source\`, \`event_name\`, \`created_at\`),
          INDEX \`IDX_tracking_events_session_name_event_created\` (\`session_key\`, \`event_name\`, \`event_id\`, \`created_at\`),
          CONSTRAINT \`FK_tracking_events_event\` FOREIGN KEY (\`event_id\`) REFERENCES \`events\`(\`id\`) ON DELETE SET NULL,
          CONSTRAINT \`FK_tracking_events_tier\` FOREIGN KEY (\`ticket_tier_id\`) REFERENCES \`ticket_tiers\`(\`id\`) ON DELETE SET NULL,
          CONSTRAINT \`FK_tracking_events_order\` FOREIGN KEY (\`order_id\`) REFERENCES \`orders\`(\`id\`) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    const orderColumns: Array<{ name: string; definition: string }> = [
      {
        name: 'traffic_source',
        definition:
          "enum ('FACEBOOK', 'TIKTOK', 'INSTAGRAM', 'YOUTUBE', 'ZALO', 'GOOGLE', 'DIRECT', 'OTHER') NOT NULL DEFAULT 'DIRECT'",
      },
      { name: 'utm_source', definition: 'varchar(100) NULL' },
      { name: 'utm_medium', definition: 'varchar(100) NULL' },
      { name: 'utm_campaign', definition: 'varchar(150) NULL' },
      { name: 'referrer', definition: 'varchar(500) NULL' },
      { name: 'session_key', definition: 'varchar(80) NULL' },
    ];

    for (const column of orderColumns) {
      if (!(await queryRunner.hasColumn('orders', column.name))) {
        await queryRunner.query(
          `ALTER TABLE \`orders\` ADD COLUMN \`${column.name}\` ${column.definition}`,
        );
      }
    }

    const table = await queryRunner.getTable('orders');
    const hasIndex = table?.indices.some(
      (idx) => idx.name === 'IDX_orders_traffic_status_created',
    );
    if (!hasIndex) {
      await queryRunner.query(
        'CREATE INDEX `IDX_orders_traffic_status_created` ON `orders` (`traffic_source`, `status`, `created_at`)',
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('tracking_events')) {
      await queryRunner.query('DROP TABLE `tracking_events`');
    }

    const table = await queryRunner.getTable('orders');
    const hasIndex = table?.indices.some(
      (idx) => idx.name === 'IDX_orders_traffic_status_created',
    );
    if (hasIndex) {
      await queryRunner.query(
        'DROP INDEX `IDX_orders_traffic_status_created` ON `orders`',
      );
    }

    for (const columnName of [
      'session_key',
      'referrer',
      'utm_campaign',
      'utm_medium',
      'utm_source',
      'traffic_source',
    ]) {
      if (await queryRunner.hasColumn('orders', columnName)) {
        await queryRunner.query(
          `ALTER TABLE \`orders\` DROP COLUMN \`${columnName}\``,
        );
      }
    }
  }
}
