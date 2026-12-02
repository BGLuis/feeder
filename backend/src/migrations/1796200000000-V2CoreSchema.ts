import { MigrationInterface, QueryRunner } from 'typeorm';

export class V2CoreSchema1796200000000 implements MigrationInterface {
  name = 'V2CoreSchema1796200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`source\` MODIFY COLUMN \`type\` enum ('RSS', 'SCRAPE', 'API') NOT NULL DEFAULT 'RSS'`,
    );
    await queryRunner.query(
      `ALTER TABLE \`source\` ADD \`deliveryMode\` enum ('INDIVIDUAL', 'DIGEST', 'NOTICE') NOT NULL DEFAULT 'INDIVIDUAL'`,
    );
    await queryRunner.query(
      `ALTER TABLE \`source\` ADD \`apiConfig\` json NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`source\` ADD \`lastSnapshotHash\` varchar(128) NULL`,
    );

    await queryRunner.query(
      `ALTER TABLE \`subscription\` ADD \`isPaused\` tinyint NOT NULL DEFAULT 0`,
    );

    await queryRunner.query(
      `ALTER TABLE \`article\` ADD \`kind\` enum ('ARTICLE', 'DIGEST', 'NOTICE') NOT NULL DEFAULT 'ARTICLE'`,
    );
    await queryRunner.query(
      `ALTER TABLE \`article\` ADD \`batchItems\` json NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`article\` ADD \`extractiveSummary\` json NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`article\` ADD \`autoTags\` json NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`article\` ADD \`entities\` json NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`article\` ADD \`simhash\` varchar(64) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`article\` ADD \`clusterId\` varchar(36) NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX \`IDX_article_clusterId\` ON \`article\` (\`clusterId\`)`,
    );

    await queryRunner.query(
      `ALTER TABLE \`user_article_state\` ADD \`feedback\` enum ('RELEVANT', 'CLICKBAIT') NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`user_article_state\` ADD \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)`,
    );
    await queryRunner.query(
      `CREATE INDEX \`IDX_user_article_state_user_article\` ON \`user_article_state\` (\`userId\`, \`articleId\`)`,
    );

    await queryRunner.query(
      `CREATE TABLE \`custom_feed\` (\`id\` varchar(36) NOT NULL, \`name\` varchar(120) NOT NULL, \`icon\` varchar(60) NULL, \`color\` varchar(32) NULL, \`subscriptionIds\` json NULL, \`tags\` json NULL, \`matchMode\` enum ('ANY', 'ALL') NOT NULL DEFAULT 'ANY', \`deliveryOverride\` enum ('INHERIT', 'INDIVIDUAL', 'DIGEST', 'NOTICE') NOT NULL DEFAULT 'INHERIT', \`notifyEnabled\` tinyint NOT NULL DEFAULT 0, \`notifyMode\` enum ('INSTANT', 'DAILY_DIGEST', 'ALERTS_ONLY') NOT NULL DEFAULT 'INSTANT', \`defaultDensity\` varchar(32) NOT NULL DEFAULT 'comfortable', \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`userId\` varchar(36) NULL, INDEX \`IDX_custom_feed_userId\` (\`userId\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`custom_feed\` ADD CONSTRAINT \`FK_custom_feed_userId\` FOREIGN KEY (\`userId\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TABLE \`notification\` (\`id\` varchar(36) NOT NULL, \`kind\` enum ('FEED', 'RULE', 'PAGE_DIFF', 'TRENDING', 'DIGEST', 'NOTICE') NOT NULL DEFAULT 'FEED', \`title\` varchar(512) NOT NULL, \`body\` text NULL, \`url\` varchar(2048) NULL, \`sourceName\` varchar(255) NULL, \`isRead\` tinyint NOT NULL DEFAULT 0, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`userId\` varchar(36) NULL, INDEX \`IDX_notification_userId\` (\`userId\`), INDEX \`IDX_notification_isRead\` (\`isRead\`), INDEX \`IDX_notification_createdAt\` (\`createdAt\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`notification\` ADD CONSTRAINT \`FK_notification_userId\` FOREIGN KEY (\`userId\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`notification\` DROP FOREIGN KEY \`FK_notification_userId\``,
    );
    await queryRunner.query(`DROP TABLE \`notification\``);

    await queryRunner.query(
      `ALTER TABLE \`custom_feed\` DROP FOREIGN KEY \`FK_custom_feed_userId\``,
    );
    await queryRunner.query(`DROP TABLE \`custom_feed\``);

    await queryRunner.query(
      `DROP INDEX \`IDX_user_article_state_user_article\` ON \`user_article_state\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`user_article_state\` DROP COLUMN \`updatedAt\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`user_article_state\` DROP COLUMN \`feedback\``,
    );

    await queryRunner.query(
      `DROP INDEX \`IDX_article_clusterId\` ON \`article\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`article\` DROP COLUMN \`clusterId\``,
    );
    await queryRunner.query(`ALTER TABLE \`article\` DROP COLUMN \`simhash\``);
    await queryRunner.query(`ALTER TABLE \`article\` DROP COLUMN \`entities\``);
    await queryRunner.query(`ALTER TABLE \`article\` DROP COLUMN \`autoTags\``);
    await queryRunner.query(
      `ALTER TABLE \`article\` DROP COLUMN \`extractiveSummary\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`article\` DROP COLUMN \`batchItems\``,
    );
    await queryRunner.query(`ALTER TABLE \`article\` DROP COLUMN \`kind\``);

    await queryRunner.query(
      `ALTER TABLE \`subscription\` DROP COLUMN \`isPaused\``,
    );

    await queryRunner.query(
      `ALTER TABLE \`source\` DROP COLUMN \`lastSnapshotHash\``,
    );
    await queryRunner.query(`ALTER TABLE \`source\` DROP COLUMN \`apiConfig\``);
    await queryRunner.query(
      `ALTER TABLE \`source\` DROP COLUMN \`deliveryMode\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`source\` MODIFY COLUMN \`type\` enum ('RSS', 'SCRAPE') NOT NULL DEFAULT 'RSS'`,
    );
  }
}
