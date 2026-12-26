import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddArticleFullTextIndex1798300400000 implements MigrationInterface {
  name = 'AddArticleFullTextIndex1798300400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE FULLTEXT INDEX \`IDX_98e9a5dcb3b0250fcf2b85e950\` ON \`article\` (\`title\`, \`content\`)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX \`IDX_98e9a5dcb3b0250fcf2b85e950\` ON \`article\``,
    );
  }
}
