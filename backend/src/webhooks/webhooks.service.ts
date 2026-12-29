import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { Repository } from 'typeorm';
import * as crypto from 'crypto';
import { WebhookDelivery } from './entities/webhook-delivery.entity';
import { Webhook } from './entities/webhook.entity';
import { CreateWebhookDto, UpdateWebhookDto } from './dto/webhooks.dto';
import { encryptSecret } from '../common/crypto/secret-box';
import { renderWebhookPayload } from './webhook-payload';
import { MAX_DELIVERIES, WebhookDispatchJobData } from './webhooks.processor';

const SAMPLE_FEED_NAME = 'Feeder test feed';
const SAMPLE_ARTICLE = {
  title: 'Test delivery from Feeder',
  url: 'https://example.com/feeder-test-article',
  content: 'This is a sample article sent to check your webhook.',
  imageUrl: 'https://example.com/feeder-test-article.jpg',
};

@Injectable()
export class WebhooksService {
  constructor(
    @InjectRepository(Webhook) private webhookRepository: Repository<Webhook>,
    @InjectRepository(WebhookDelivery)
    private deliveryRepository: Repository<WebhookDelivery>,
    @InjectQueue('webhooks') private webhooksQueue: Queue,
  ) {}

  async create(userId: string, data: CreateWebhookDto) {
    const webhook = new Webhook();
    webhook.user = { id: userId } as any;
    webhook.url = data.url;
    webhook.secret = encryptSecret(
      data.secret || crypto.randomBytes(32).toString('hex'),
    );
    webhook.triggerType = data.triggerType || 'ALL';
    webhook.triggerValue = data.triggerValue || '';
    webhook.payloadTemplate = data.payloadTemplate || '';
    webhook.isActive = true;

    return this.toPublic(await this.webhookRepository.save(webhook));
  }

  async findAll(userId: string) {
    const webhooks = await this.webhookRepository.find({
      where: { user: { id: userId } },
    });
    return webhooks.map((w) => this.toPublic(w));
  }

  async update(userId: string, webhookId: string, data: UpdateWebhookDto) {
    const webhook = await this.findOwned(userId, webhookId);

    if (data.url !== undefined) webhook.url = data.url;
    // DTO guarantees a non-empty secret of >= 16 chars when present; never
    // allow downgrading to an empty/weak signing key.
    if (data.secret) webhook.secret = encryptSecret(data.secret);
    if (data.triggerType !== undefined) webhook.triggerType = data.triggerType;
    if (data.triggerValue !== undefined)
      webhook.triggerValue = data.triggerValue;
    if (data.payloadTemplate !== undefined)
      webhook.payloadTemplate = data.payloadTemplate;
    if (data.isActive !== undefined) webhook.isActive = data.isActive;

    return this.toPublic(await this.webhookRepository.save(webhook));
  }

  async remove(userId: string, webhookId: string) {
    return this.webhookRepository.delete({
      id: webhookId,
      user: { id: userId } as any,
    });
  }

  // Works on inactive webhooks too, so one can be checked before it is turned on.
  async sendTest(userId: string, webhookId: string) {
    const webhook = await this.findOwned(userId, webhookId);

    let payload: any = null;
    try {
      payload = renderWebhookPayload(
        webhook.payloadTemplate,
        SAMPLE_ARTICLE,
        SAMPLE_FEED_NAME,
      );
    } catch {
      /* rejected below, together with templates that render to null */
    }
    if (!payload) {
      throw new BadRequestException('Payload template is not valid JSON');
    }

    const job: WebhookDispatchJobData = {
      webhookId: webhook.id,
      targetUrl: webhook.url,
      secret: webhook.secret,
      payload,
    };
    await this.webhooksQueue.add('dispatch', job);
    return { queued: true };
  }

  async findDeliveries(userId: string, webhookId: string) {
    await this.findOwned(userId, webhookId);
    return this.deliveryRepository.find({
      where: { webhook: { id: webhookId } },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: MAX_DELIVERIES,
    });
  }

  private async findOwned(userId: string, webhookId: string) {
    const webhook = await this.webhookRepository.findOne({
      where: { id: webhookId, user: { id: userId } as any },
    });
    if (!webhook) throw new NotFoundException('Webhook not found');
    return webhook;
  }

  // The HMAC signing secret never leaves the server: it is write-only over the
  // API. Strip it from everything returned to the client.
  private toPublic(webhook: Webhook): Omit<Webhook, 'secret'> {
    const { secret, ...rest } = webhook;
    void secret;
    return rest;
  }
}
