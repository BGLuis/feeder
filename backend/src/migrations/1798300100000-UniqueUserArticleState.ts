import { MigrationInterface, QueryRunner } from 'typeorm';
import { makeArticleStatesUnique } from '../database/deduplicate-subscriptions';

export class UniqueUserArticleState1798300100000 implements MigrationInterface {
  name = 'UniqueUserArticleState1798300100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await makeArticleStatesUnique(queryRunner);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`user_article_state\` DROP INDEX \`IDX_6045ce17768e8095ae67c6fb27\`, ADD INDEX \`IDX_6045ce17768e8095ae67c6fb27\` (\`userId\`, \`articleId\`)`,
    );
  }
}
