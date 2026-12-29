import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddEventHotlineColumn1798800000000 implements MigrationInterface {
  name = 'AddEventHotlineColumn1798800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasColumn('events', 'hotline'))) {
      await queryRunner.query(
        `ALTER TABLE \`events\` ADD COLUMN \`hotline\` varchar(20) NULL AFTER \`city\``,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('events', 'hotline')) {
      await queryRunner.dropColumn('events', 'hotline');
    }
  }
}
