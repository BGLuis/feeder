import { MigrationInterface, QueryRunner } from 'typeorm';

export class V2FeatureModulesSchema1796200100000 implements MigrationInterface {
  name = 'V2FeatureModulesSchema1796200100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`webhook\` ADD \`lastDeliveryAt\` datetime NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`webhook\` ADD \`lastStatusCode\` int NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`webhook\` ADD \`lastError\` text NULL`,
    );

    await queryRunner.query(
      `CREATE TABLE \`alert_rule\` (\`id\` varchar(36) NOT NULL, \`name\` varchar(200) NOT NULL, \`isActive\` tinyint NOT NULL DEFAULT 1, \`scopeType\` enum ('ALL', 'CUSTOM_FEED', 'TAG', 'SOURCE', 'WATCHLIST') NOT NULL DEFAULT 'ALL', \`scopeValue\` varchar(255) NULL, \`matchMode\` enum ('ALL', 'ANY') NOT NULL DEFAULT 'ALL', \`conditions\` json NOT NULL, \`notifyInApp\` tinyint NOT NULL DEFAULT 1, \`webhookIds\` json NULL, \`matchCount\` int NOT NULL DEFAULT '0', \`lastMatchedAt\` datetime NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`userId\` varchar(36) NULL, INDEX \`IDX_alert_rule_userId\` (\`userId\`), INDEX \`IDX_alert_rule_userId_isActive\` (\`userId\`, \`isActive\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`alert_rule\` ADD CONSTRAINT \`FK_alert_rule_userId\` FOREIGN KEY (\`userId\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TABLE \`page_monitor\` (\`id\` varchar(36) NOT NULL, \`articleId\` varchar(36) NULL, \`title\` varchar(512) NOT NULL, \`url\` varchar(2048) NOT NULL, \`cssSelector\` varchar(500) NULL, \`mode\` enum ('TEXT', 'NUMBER') NOT NULL DEFAULT 'TEXT', \`useBrowser\` tinyint NOT NULL DEFAULT 0, \`checkIntervalMinutes\` int NOT NULL DEFAULT '60', \`lastText\` text NULL, \`lastHash\` varchar(64) NULL, \`lastCheckedAt\` datetime NULL, \`nextCheckAt\` datetime NULL, \`hasUnseenDiff\` tinyint NOT NULL DEFAULT 0, \`lastChangedAt\` datetime NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`userId\` varchar(36) NULL, INDEX \`IDX_page_monitor_userId\` (\`userId\`), INDEX \`IDX_page_monitor_nextCheckAt\` (\`nextCheckAt\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`page_monitor\` ADD CONSTRAINT \`FK_page_monitor_userId\` FOREIGN KEY (\`userId\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TABLE \`page_change_snapshot\` (\`id\` varchar(36) NOT NULL, \`previousText\` text NOT NULL, \`newText\` text NOT NULL, \`diffLines\` json NOT NULL, \`detectedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`monitorId\` varchar(36) NULL, INDEX \`IDX_page_change_snapshot_monitorId\` (\`monitorId\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`page_change_snapshot\` ADD CONSTRAINT \`FK_page_change_snapshot_monitorId\` FOREIGN KEY (\`monitorId\`) REFERENCES \`page_monitor\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TABLE \`story_cluster\` (\`id\` varchar(36) NOT NULL, \`representativeArticleId\` varchar(36) NULL, \`topicLabel\` varchar(512) NOT NULL, \`articleCount\` int NOT NULL DEFAULT '1', \`sourceNames\` json NOT NULL, \`firstPublishedAt\` datetime NULL, \`lastPublishedAt\` datetime NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), INDEX \`IDX_story_cluster_lastPublishedAt\` (\`lastPublishedAt\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );

    await queryRunner.query(
      `CREATE TABLE \`trending_topic\` (\`id\` varchar(36) NOT NULL, \`term\` varchar(128) NOT NULL, \`zScore\` double NOT NULL, \`burstMultiplier\` double NOT NULL, \`sourcesCount\` int NOT NULL, \`windowHours\` int NOT NULL DEFAULT '24', \`sampleArticleIds\` json NULL, \`isActive\` tinyint NOT NULL DEFAULT 1, \`detectedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), INDEX \`IDX_trending_topic_term\` (\`term\`), INDEX \`IDX_trending_topic_isActive\` (\`isActive\`), INDEX \`IDX_trending_topic_detectedAt\` (\`detectedAt\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE \`trending_topic\``);
    await queryRunner.query(`DROP TABLE \`story_cluster\``);
    await queryRunner.query(
      `ALTER TABLE \`page_change_snapshot\` DROP FOREIGN KEY \`FK_page_change_snapshot_monitorId\``,
    );
    await queryRunner.query(`DROP TABLE \`page_change_snapshot\``);
    await queryRunner.query(
      `ALTER TABLE \`page_monitor\` DROP FOREIGN KEY \`FK_page_monitor_userId\``,
    );
    await queryRunner.query(`DROP TABLE \`page_monitor\``);
    await queryRunner.query(
      `ALTER TABLE \`alert_rule\` DROP FOREIGN KEY \`FK_alert_rule_userId\``,
    );
    await queryRunner.query(`DROP TABLE \`alert_rule\``);
    await queryRunner.query(
      `ALTER TABLE \`webhook\` DROP COLUMN \`lastError\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`webhook\` DROP COLUMN \`lastStatusCode\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`webhook\` DROP COLUMN \`lastDeliveryAt\``,
    );
  }
}
