import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTrafficVisitsTable1799300000000
  implements MigrationInterface
{
  name = 'CreateTrafficVisitsTable1799300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('traffic_visits')) {
      return;
    }

    await queryRunner.query(`
      CREATE TABLE \`traffic_visits\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`event_id\` int NULL,
        \`source\` enum ('FACEBOOK', 'TIKTOK', 'INSTAGRAM', 'YOUTUBE', 'ZALO', 'GOOGLE', 'DIRECT', 'OTHER') NOT NULL DEFAULT 'DIRECT',
        \`utm_source\` varchar(100) NULL,
        \`utm_medium\` varchar(100) NULL,
        \`utm_campaign\` varchar(150) NULL,
        \`referrer\` varchar(500) NULL,
        \`landing_path\` varchar(255) NULL,
        \`session_key\` varchar(80) NULL,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        INDEX \`IDX_traffic_visits_created_source\` (\`created_at\`, \`source\`),
        INDEX \`IDX_traffic_visits_event_created_source\` (\`event_id\`, \`created_at\`, \`source\`),
        INDEX \`IDX_traffic_visits_session_event_created\` (\`session_key\`, \`event_id\`, \`created_at\`),
        CONSTRAINT \`FK_traffic_visits_event\` FOREIGN KEY (\`event_id\`) REFERENCES \`events\`(\`id\`) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('traffic_visits')) {
      await queryRunner.query(`DROP TABLE \`traffic_visits\``);
    }
  }
}
