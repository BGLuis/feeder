import { MigrationInterface, QueryRunner } from 'typeorm';

// Gives the hand-named V2 indexes and foreign keys the names and columns the
// entities declare, and drops one redundant index. `migration:generate` output
// cannot be used here: it drops indexes that back a foreign key in a statement
// of their own, which MySQL refuses. One ALTER TABLE per table keeps every
// foreign key covered.
export class AlignV2IndexesAndForeignKeys1796200300000 implements MigrationInterface {
  name = 'AlignV2IndexesAndForeignKeys1796200300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`article\` RENAME INDEX \`IDX_article_clusterId\` TO \`IDX_5f7328d37017c80912523ab470\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`user_article_state\` RENAME INDEX \`IDX_user_article_state_user_article\` TO \`IDX_6045ce17768e8095ae67c6fb27\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`story_cluster\` RENAME INDEX \`IDX_story_cluster_lastPublishedAt\` TO \`IDX_714f50cb99716133033e503881\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`trending_topic\` RENAME INDEX \`IDX_trending_topic_term\` TO \`IDX_5d68d0db156e0b468116dba152\`, RENAME INDEX \`IDX_trending_topic_isActive\` TO \`IDX_2595202f445a5fd686a0cdd111\`, RENAME INDEX \`IDX_trending_topic_detectedAt\` TO \`IDX_e4fa6f370719c769377e6e807f\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`custom_feed\` RENAME INDEX \`IDX_custom_feed_userId\` TO \`IDX_260610dd34a94c21afebcaaaca\`, DROP FOREIGN KEY \`FK_custom_feed_userId\`, ADD CONSTRAINT \`FK_260610dd34a94c21afebcaaaca6\` FOREIGN KEY (\`userId\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`notification\` RENAME INDEX \`IDX_notification_userId\` TO \`IDX_1ced25315eb974b73391fb1c81\`, RENAME INDEX \`IDX_notification_isRead\` TO \`IDX_080ab397c379af09b9d2169e5b\`, RENAME INDEX \`IDX_notification_createdAt\` TO \`IDX_b11a5e627c41d4dc3170f1d370\`, DROP FOREIGN KEY \`FK_notification_userId\`, ADD CONSTRAINT \`FK_1ced25315eb974b73391fb1c81b\` FOREIGN KEY (\`userId\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`alert_rule\` DROP INDEX \`IDX_alert_rule_userId\`, RENAME INDEX \`IDX_alert_rule_userId_isActive\` TO \`IDX_147979cc2c85b10d41d23267ed\`, DROP FOREIGN KEY \`FK_alert_rule_userId\`, ADD CONSTRAINT \`FK_7dd8e010a54bf93767515193b0f\` FOREIGN KEY (\`userId\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`page_monitor\` RENAME INDEX \`IDX_page_monitor_nextCheckAt\` TO \`IDX_2f7bdd7305f0c068c3ca7a8217\`, DROP INDEX \`IDX_page_monitor_userId\`, ADD INDEX \`IDX_04c1d95aecda212eb2e039aacb\` (\`userId\`, \`hasUnseenDiff\`), DROP FOREIGN KEY \`FK_page_monitor_userId\`, ADD CONSTRAINT \`FK_af8837f9c0e9b597b5ad68cd9b7\` FOREIGN KEY (\`userId\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`page_change_snapshot\` DROP INDEX \`IDX_page_change_snapshot_monitorId\`, ADD INDEX \`IDX_9dc172f3e2a351305cc773d82c\` (\`monitorId\`, \`detectedAt\`), DROP FOREIGN KEY \`FK_page_change_snapshot_monitorId\`, ADD CONSTRAINT \`FK_c6cd8625a7f3e2e622d24ded575\` FOREIGN KEY (\`monitorId\`) REFERENCES \`page_monitor\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`page_change_snapshot\` DROP INDEX \`IDX_9dc172f3e2a351305cc773d82c\`, ADD INDEX \`IDX_page_change_snapshot_monitorId\` (\`monitorId\`), DROP FOREIGN KEY \`FK_c6cd8625a7f3e2e622d24ded575\`, ADD CONSTRAINT \`FK_page_change_snapshot_monitorId\` FOREIGN KEY (\`monitorId\`) REFERENCES \`page_monitor\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`page_monitor\` RENAME INDEX \`IDX_2f7bdd7305f0c068c3ca7a8217\` TO \`IDX_page_monitor_nextCheckAt\`, DROP INDEX \`IDX_04c1d95aecda212eb2e039aacb\`, ADD INDEX \`IDX_page_monitor_userId\` (\`userId\`), DROP FOREIGN KEY \`FK_af8837f9c0e9b597b5ad68cd9b7\`, ADD CONSTRAINT \`FK_page_monitor_userId\` FOREIGN KEY (\`userId\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`alert_rule\` ADD INDEX \`IDX_alert_rule_userId\` (\`userId\`), RENAME INDEX \`IDX_147979cc2c85b10d41d23267ed\` TO \`IDX_alert_rule_userId_isActive\`, DROP FOREIGN KEY \`FK_7dd8e010a54bf93767515193b0f\`, ADD CONSTRAINT \`FK_alert_rule_userId\` FOREIGN KEY (\`userId\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`notification\` RENAME INDEX \`IDX_1ced25315eb974b73391fb1c81\` TO \`IDX_notification_userId\`, RENAME INDEX \`IDX_080ab397c379af09b9d2169e5b\` TO \`IDX_notification_isRead\`, RENAME INDEX \`IDX_b11a5e627c41d4dc3170f1d370\` TO \`IDX_notification_createdAt\`, DROP FOREIGN KEY \`FK_1ced25315eb974b73391fb1c81b\`, ADD CONSTRAINT \`FK_notification_userId\` FOREIGN KEY (\`userId\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`custom_feed\` RENAME INDEX \`IDX_260610dd34a94c21afebcaaaca\` TO \`IDX_custom_feed_userId\`, DROP FOREIGN KEY \`FK_260610dd34a94c21afebcaaaca6\`, ADD CONSTRAINT \`FK_custom_feed_userId\` FOREIGN KEY (\`userId\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`trending_topic\` RENAME INDEX \`IDX_5d68d0db156e0b468116dba152\` TO \`IDX_trending_topic_term\`, RENAME INDEX \`IDX_2595202f445a5fd686a0cdd111\` TO \`IDX_trending_topic_isActive\`, RENAME INDEX \`IDX_e4fa6f370719c769377e6e807f\` TO \`IDX_trending_topic_detectedAt\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`story_cluster\` RENAME INDEX \`IDX_714f50cb99716133033e503881\` TO \`IDX_story_cluster_lastPublishedAt\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`user_article_state\` RENAME INDEX \`IDX_6045ce17768e8095ae67c6fb27\` TO \`IDX_user_article_state_user_article\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`article\` RENAME INDEX \`IDX_5f7328d37017c80912523ab470\` TO \`IDX_article_clusterId\``,
    );
  }
}
