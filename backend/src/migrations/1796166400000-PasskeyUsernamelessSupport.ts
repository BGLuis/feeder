import { MigrationInterface, QueryRunner } from 'typeorm';

export class PasskeyUsernamelessSupport1796166400000
  implements MigrationInterface
{
  name = 'PasskeyUsernamelessSupport1796166400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`user_credential\` ADD \`webAuthnUserID\` varchar(255) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`user_credential\` ADD UNIQUE INDEX \`UQ_user_credential_credentialID\` (\`credentialID\`)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`user_credential\` DROP INDEX \`UQ_user_credential_credentialID\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`user_credential\` DROP COLUMN \`webAuthnUserID\``,
    );
  }
}
