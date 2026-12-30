import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPayoutProofImageAndDropNote1799100000000
  implements MigrationInterface
{
  name = 'AddPayoutProofImageAndDropNote1799100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasColumn('event_payouts', 'proof_image_url'))) {
      await queryRunner.query(
        `ALTER TABLE \`event_payouts\` ADD COLUMN \`proof_image_url\` varchar(500) NULL AFTER \`transfer_ref\``,
      );
    }
    if (await queryRunner.hasColumn('event_payouts', 'note')) {
      await queryRunner.dropColumn('event_payouts', 'note');
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasColumn('event_payouts', 'note'))) {
      await queryRunner.query(
        `ALTER TABLE \`event_payouts\` ADD COLUMN \`note\` text NULL AFTER \`transfer_ref\``,
      );
    }
    if (await queryRunner.hasColumn('event_payouts', 'proof_image_url')) {
      await queryRunner.dropColumn('event_payouts', 'proof_image_url');
    }
  }
}
