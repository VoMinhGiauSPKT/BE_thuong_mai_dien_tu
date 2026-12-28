import type { MigrationInterface, QueryRunner } from 'typeorm';

export class RemoveResolutionTypeColumn1798500000000 implements MigrationInterface {
  name = 'RemoveResolutionTypeColumn1798500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('event_complaints', 'resolution_type')) {
      await queryRunner.dropColumn('event_complaints', 'resolution_type');
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasColumn('event_complaints', 'resolution_type'))) {
      await queryRunner.query(
        `ALTER TABLE \`event_complaints\` ADD COLUMN \`resolution_type\` enum ('REFUND', 'VOUCHER_COMPENSATION', 'EXPLANATION', 'REJECTED') NULL AFTER \`status\``,
      );
    }
  }
}
