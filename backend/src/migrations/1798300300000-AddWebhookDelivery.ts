import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWebhookDelivery1798300300000 implements MigrationInterface {
  name = 'AddWebhookDelivery1798300300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`webhook_delivery\` (\`id\` varchar(36) NOT NULL, \`statusCode\` int NULL, \`durationMs\` int NOT NULL, \`error\` text NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`webhookId\` varchar(36) NOT NULL, INDEX \`IDX_bd6b16cc0e7f7518dd355586d1\` (\`webhookId\`, \`createdAt\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`webhook_delivery\` ADD CONSTRAINT \`FK_756f07a5beb3326ea1488192d89\` FOREIGN KEY (\`webhookId\`) REFERENCES \`webhook\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE \`webhook_delivery\``);
  }
}
