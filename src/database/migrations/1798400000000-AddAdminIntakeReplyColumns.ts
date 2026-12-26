import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAdminIntakeReplyColumns1798400000000 implements MigrationInterface {
  name = 'AddAdminIntakeReplyColumns1798400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasColumn('event_complaints', 'intake_reply'))) {
      await queryRunner.query(
        `ALTER TABLE \`event_complaints\` ADD COLUMN \`intake_reply\` text NULL AFTER \`admin_replied_at\``,
      );
    }
    if (
      !(await queryRunner.hasColumn('event_complaints', 'intake_replied_at'))
    ) {
      await queryRunner.query(
        `ALTER TABLE \`event_complaints\` ADD COLUMN \`intake_replied_at\` datetime NULL AFTER \`intake_reply\``,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('event_complaints', 'intake_replied_at')) {
      await queryRunner.dropColumn('event_complaints', 'intake_replied_at');
    }
    if (await queryRunner.hasColumn('event_complaints', 'intake_reply')) {
      await queryRunner.dropColumn('event_complaints', 'intake_reply');
    }
  }
}
