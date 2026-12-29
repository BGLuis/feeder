import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The scraper now stores the full-size image of an imageboard post, but it
 * skips the posts it already has, so those would keep the thumbnail.
 */
export class UseFullSizeImageboardImages1798300600000 implements MigrationInterface {
  name = 'UseFullSizeImageboardImages1798300600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE \`article\` SET \`imageUrl\` = REGEXP_REPLACE(\`imageUrl\`, '/!thumbs/([0-9a-f]{40})/[0-9]+/([0-9]+)[a-z]([.][0-9a-z_]+)$', '/!media/$1/$2$3') WHERE \`imageUrl\` LIKE '%/!thumbs/%'`,
    );
  }

  public async down(): Promise<void> {
    // The size of the thumbnail is not kept, and the full image stays valid.
  }
}
