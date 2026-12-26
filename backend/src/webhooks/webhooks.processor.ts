import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import * as crypto from 'crypto';
import { Repository } from 'typeorm';
import { safeFetch, SsrfBlockedError } from '../common/net/ssrf-guard';
import { decryptSecret } from '../common/crypto/secret-box';
import { WebhookDelivery } from './entities/webhook-delivery.entity';
import { Webhook } from './entities/webhook.entity';

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 64 * 1024;
const ERROR_MAX_CHARS = 1_000;
export const MAX_DELIVERIES = 20;
const PRUNE_BATCH = 100;

export interface WebhookDispatchJobData {
  webhookId?: string;
  targetUrl: string;
  secret: string;
  payload: any;
}

@Processor('webhooks', {
  concurrency: 10,
  limiter: { max: 50, duration: 1000 },
})
export class WebhooksProcessor extends WorkerHost {
  private readonly logger = new Logger(WebhooksProcessor.name);

  constructor(
    private readonly config: ConfigService,
    @InjectRepository(WebhookDelivery)
    private readonly deliveryRepository: Repository<WebhookDelivery>,
    @Optional()
    @InjectRepository(Webhook)
    private readonly webhookRepository?: Repository<Webhook>,
  ) {
    super();
  }

  async process(job: Job<WebhookDispatchJobData, any, string>): Promise<any> {
    const { webhookId, targetUrl, secret, payload } = job.data;
    const startedAt = Date.now();

    if (!secret) {
      // Unsignable — do not silently deliver an unauthenticated request.
      const msg = `Webhook job ${job.id} has no signing secret`;
      await this.recordDelivery(webhookId, startedAt, null, msg);
      throw new Error(msg);
    }

    // Secrets are stored and queued encrypted; recover the real key only here,
    // in memory, to sign. decryptSecret passes plaintext through for pre-encryption rows.
    let signingSecret: string;
    try {
      signingSecret = decryptSecret(secret);
    } catch (error) {
      await this.recordDelivery(
        webhookId,
        startedAt,
        null,
        'Signing secret could not be decrypted',
      );
      throw error;
    }

    const payloadString = JSON.stringify(payload);
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = crypto
      .createHmac('sha256', signingSecret)
      .update(`${timestamp}.${payloadString}`)
      .digest('hex');

    this.logger.log(`Dispatching webhook ${job.id} to ${targetUrl}`);

    let response: Response;
    try {
      response = await safeFetch(
        targetUrl,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-feeder-timestamp': timestamp,
            'x-feeder-signature': `t=${timestamp},v1=${signature}`,
          },
          body: payloadString,
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        },
        this.config.get<string>('SSRF_ALLOWED_HOSTS'),
      );
    } catch (error) {
      if (error instanceof SsrfBlockedError) {
        // Not retryable: the target is fundamentally disallowed.
        this.logger.warn(
          `Webhook ${job.id} blocked: ${error.message}. Discarding.`,
        );
        // The guard's reason names resolved addresses, and telling "blocked" from
        // "not found" would let a user probe internal hostnames.
        await this.recordDelivery(
          webhookId,
          startedAt,
          null,
          'Target could not be resolved or is not allowed',
        );
        return { blocked: true, reason: error.message };
      }
      const errMsg = error instanceof Error ? error.message : String(error);
      // fetch() only says "fetch failed"; what went wrong is in its cause.
      const cause = (error as { cause?: { code?: string } })?.cause?.code;
      await this.recordDelivery(
        webhookId,
        startedAt,
        null,
        cause ? `${errMsg} (${cause})` : errMsg,
      );
      this.logger.error(`Failed to dispatch webhook ${job.id}`, error as Error);
      throw error;
    }

    // Drain a bounded amount of the body so the socket is released.
    await this.drain(response);

    if (!response.ok) {
      const errMsg = `Webhook ${job.id} -> ${targetUrl} responded ${response.status}`;
      await this.recordDelivery(
        webhookId,
        startedAt,
        response.status,
        `Receiver responded ${response.status}`,
      );
      // Treat as a failure so BullMQ retries with backoff.
      throw new Error(errMsg);
    }

    await this.recordDelivery(webhookId, startedAt, response.status, null);
    this.logger.log(`Webhook ${job.id} delivered (${response.status})`);
    return { status: response.status };
  }

  private async recordDelivery(
    webhookId: string | undefined,
    startedAt: number,
    statusCode: number | null,
    rawError: string | null,
  ): Promise<void> {
    if (!webhookId || !this.webhookRepository) return;
    const durationMs = Date.now() - startedAt;
    // Library messages may quote the URL, which often carries credentials.
    const error =
      rawError
        ?.replace(/https?:\/\/\S+/gi, '[url]')
        .slice(0, ERROR_MAX_CHARS) ?? null;
    try {
      await this.webhookRepository.update(webhookId, {
        lastDeliveryAt: new Date(),
        lastStatusCode: statusCode,
        lastError: error,
      });
      await this.deliveryRepository.insert({
        webhook: { id: webhookId },
        statusCode,
        durationMs,
        error,
      });
      await this.pruneDeliveries(webhookId);
    } catch (err) {
      this.logger.warn(
        `Failed to record delivery status for webhook ${webhookId}: ${(err as Error).message}`,
      );
    }
  }

  // Deletes by id rather than "all but the newest 20": a row that already has 20
  // newer ones can never re-enter the window, so concurrent deliveries cannot
  // delete each other's fresh rows, and the last one to prune leaves exactly 20.
  private async pruneDeliveries(webhookId: string): Promise<void> {
    const stale = await this.deliveryRepository.find({
      // createdAt too: TypeORM orders a paged join only by selected columns.
      select: { id: true, createdAt: true },
      where: { webhook: { id: webhookId } },
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: MAX_DELIVERIES,
      take: PRUNE_BATCH,
    });
    if (stale.length === 0) return;
    await this.deliveryRepository.delete(stale.map((d) => d.id));
  }

  private async drain(response: Response): Promise<void> {
    try {
      const reader = response.body?.getReader();
      if (!reader) return;
      let read = 0;
      while (read < MAX_RESPONSE_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        read += value?.byteLength ?? 0;
      }
      await reader.cancel().catch(() => undefined);
    } catch {
      /* best-effort */
    }
  }
}
