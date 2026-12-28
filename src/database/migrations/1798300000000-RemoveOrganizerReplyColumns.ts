import type { MigrationInterface, QueryRunner } from 'typeorm';

export class RemoveOrganizerReplyColumns1798300000000 implements MigrationInterface {
  name = 'RemoveOrganizerReplyColumns1798300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('event_complaints', 'organizer_reply')) {
      await queryRunner.dropColumn('event_complaints', 'organizer_reply');
    }
    if (
      await queryRunner.hasColumn('event_complaints', 'organizer_replied_at')
    ) {
      await queryRunner.dropColumn('event_complaints', 'organizer_replied_at');
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasColumn('event_complaints', 'organizer_reply'))) {
      await queryRunner.query(
        `ALTER TABLE \`event_complaints\` ADD COLUMN \`organizer_reply\` text NULL AFTER \`resolution_type\``,
      );
    }
    if (
      !(await queryRunner.hasColumn(
        'event_complaints',
        'organizer_replied_at',
      ))
    ) {
      await queryRunner.query(
        `ALTER TABLE \`event_complaints\` ADD COLUMN \`organizer_replied_at\` datetime NULL AFTER \`organizer_reply\``,
      );
    }
  }
}
