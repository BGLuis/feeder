import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSubscriptionHideFromTimeline1796200200000 implements MigrationInterface {
  name = 'AddSubscriptionHideFromTimeline1796200200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`subscription\` ADD \`hideFromTimeline\` tinyint NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`subscription\` DROP COLUMN \`hideFromTimeline\``,
    );
  }
}
