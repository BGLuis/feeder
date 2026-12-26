import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddArticleFullTextIndex1798300400000 implements MigrationInterface {
  name = 'AddArticleFullTextIndex1798300400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // On a large table this takes minutes. If the backend dies meanwhile, MySQL
    // still finishes the index but the migration is not recorded. The next boot
    // waits here for that build and must then accept its result.
    try {
      await queryRunner.query(
        `CREATE FULLTEXT INDEX \`IDX_98e9a5dcb3b0250fcf2b85e950\` ON \`article\` (\`title\`, \`content\`)`,
      );
    } catch (error) {
      if ((error as { code?: string }).code !== 'ER_DUP_KEYNAME') throw error;
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX \`IDX_98e9a5dcb3b0250fcf2b85e950\` ON \`article\``,
    );
  }
}
