import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTicketTierMapShapeColumn1799500000000
  implements MigrationInterface
{
  name = 'AddTicketTierMapShapeColumn1799500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasColumn('ticket_tiers', 'map_shape'))) {
      await queryRunner.query(
        'ALTER TABLE `ticket_tiers` ADD COLUMN `map_shape` json NULL',
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('ticket_tiers', 'map_shape')) {
      await queryRunner.query(
        'ALTER TABLE `ticket_tiers` DROP COLUMN `map_shape`',
      );
    }
  }
}
