import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPayoutNoteColumn1799200000000 implements MigrationInterface {
  name = 'AddPayoutNoteColumn1799200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasColumn('event_payouts', 'note'))) {
      await queryRunner.query(
        `ALTER TABLE \`event_payouts\` ADD COLUMN \`note\` text NULL AFTER \`proof_image_url\``,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('event_payouts', 'note')) {
      await queryRunner.dropColumn('event_payouts', 'note');
    }
  }
}
