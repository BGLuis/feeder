import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSourceValidators1798300200000 implements MigrationInterface {
  name = 'AddSourceValidators1798300200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`source\` ADD \`etag\` varchar(255) NULL, ADD \`lastModified\` varchar(255) NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`source\` DROP COLUMN \`lastModified\`, DROP COLUMN \`etag\``,
    );
  }
}
