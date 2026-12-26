import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddArticleRetention1798300600000 implements MigrationInterface {
  name = 'AddArticleRetention1798300600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Two statements: adding the column with its default would stamp every
    // existing article with the time of the migration.
    await queryRunner.query(
      `ALTER TABLE \`article\` ADD \`createdAt\` datetime(6) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`article\` MODIFY \`createdAt\` datetime(6) NULL DEFAULT CURRENT_TIMESTAMP(6)`,
    );
    await queryRunner.query(
      `CREATE TABLE \`deleted_article\` (\`id\` varchar(36) NOT NULL, \`url\` varchar(700) NOT NULL, \`sourceId\` varchar(36) NULL, INDEX \`IDX_c620c3caa077c93a9c5ce7dddf\` (\`sourceId\`, \`url\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`deleted_article\` ADD CONSTRAINT \`FK_339227592d55c53bab3968960a8\` FOREIGN KEY (\`sourceId\`) REFERENCES \`source\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE `deleted_article`');
    await queryRunner.query('ALTER TABLE `article` DROP COLUMN `createdAt`');
  }
}
