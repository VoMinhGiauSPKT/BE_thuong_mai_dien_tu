import type { MigrationInterface, QueryRunner } from 'typeorm';

export class SimplifyComplaintsToAdminOnly1798700000000 implements MigrationInterface {
  name = 'SimplifyComplaintsToAdminOnly1798700000000';

  private async hasIndex(
    queryRunner: QueryRunner,
    tableName: string,
    indexName: string,
  ): Promise<boolean> {
    const rows: unknown = await queryRunner.query(
      `SHOW INDEX FROM \`${tableName}\` WHERE Key_name = ?`,
      [indexName],
    );
    return Array.isArray(rows) && rows.length > 0;
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('event_complaints', 'target')) {
      // Remove Organizer-only complaints before restoring unique (user_id, event_id).
      await queryRunner.query(
        `DELETE FROM \`event_complaints\` WHERE \`target\` = 'ORGANIZER'`,
      );
    }

    if (
      !(await this.hasIndex(
        queryRunner,
        'event_complaints',
        'UQ_event_complaints_user_event',
      ))
    ) {
      await queryRunner.query(
        `ALTER TABLE \`event_complaints\` ADD UNIQUE INDEX \`UQ_event_complaints_user_event\` (\`user_id\`, \`event_id\`)`,
      );
    }

    if (
      await this.hasIndex(
        queryRunner,
        'event_complaints',
        'IDX_event_complaints_target_status_created',
      )
    ) {
      await queryRunner.query(
        `ALTER TABLE \`event_complaints\` DROP INDEX \`IDX_event_complaints_target_status_created\``,
      );
    }

    if (
      await this.hasIndex(
        queryRunner,
        'event_complaints',
        'UQ_event_complaints_user_event_target',
      )
    ) {
      await queryRunner.query(
        `ALTER TABLE \`event_complaints\` DROP INDEX \`UQ_event_complaints_user_event_target\``,
      );
    }

    if (
      await queryRunner.hasColumn('event_complaints', 'organizer_replied_at')
    ) {
      await queryRunner.dropColumn('event_complaints', 'organizer_replied_at');
    }

    if (await queryRunner.hasColumn('event_complaints', 'organizer_reply')) {
      await queryRunner.dropColumn('event_complaints', 'organizer_reply');
    }

    if (await queryRunner.hasColumn('event_complaints', 'target')) {
      await queryRunner.dropColumn('event_complaints', 'target');
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasColumn('event_complaints', 'target'))) {
      await queryRunner.query(
        `ALTER TABLE \`event_complaints\` ADD COLUMN \`target\` enum ('ORGANIZER', 'ADMIN') NOT NULL DEFAULT 'ADMIN' AFTER \`event_id\``,
      );
    }

    if (
      !(await queryRunner.hasColumn('event_complaints', 'organizer_reply'))
    ) {
      await queryRunner.query(
        `ALTER TABLE \`event_complaints\` ADD COLUMN \`organizer_reply\` text NULL AFTER \`status\``,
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

    if (
      !(await this.hasIndex(
        queryRunner,
        'event_complaints',
        'UQ_event_complaints_user_event_target',
      ))
    ) {
      await queryRunner.query(
        `ALTER TABLE \`event_complaints\` ADD UNIQUE INDEX \`UQ_event_complaints_user_event_target\` (\`user_id\`, \`event_id\`, \`target\`)`,
      );
    }

    if (
      !(await this.hasIndex(
        queryRunner,
        'event_complaints',
        'IDX_event_complaints_target_status_created',
      ))
    ) {
      await queryRunner.query(
        `ALTER TABLE \`event_complaints\` ADD INDEX \`IDX_event_complaints_target_status_created\` (\`target\`, \`status\`, \`created_at\`)`,
      );
    }

    if (
      await this.hasIndex(
        queryRunner,
        'event_complaints',
        'UQ_event_complaints_user_event',
      )
    ) {
      await queryRunner.query(
        `ALTER TABLE \`event_complaints\` DROP INDEX \`UQ_event_complaints_user_event\``,
      );
    }
  }
}
