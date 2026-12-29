import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSubscriptionFilter1798300500000 implements MigrationInterface {
  name = 'AddSubscriptionFilter1798300500000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`subscription\` ADD \`filterHasImage\` tinyint NOT NULL DEFAULT 0, ADD \`filterKeywords\` json NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`subscription\` DROP COLUMN \`filterKeywords\`, DROP COLUMN \`filterHasImage\``,
    );
  }
}
