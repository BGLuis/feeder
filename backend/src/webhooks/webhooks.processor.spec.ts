import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import * as crypto from 'crypto';
import { WebhooksProcessor } from './webhooks.processor';
import { Webhook } from './entities/webhook.entity';
import { WebhookDelivery } from './entities/webhook-delivery.entity';
import { safeFetch, SsrfBlockedError } from '../common/net/ssrf-guard';
import { encryptSecret } from '../common/crypto/secret-box';

jest.mock('../common/net/ssrf-guard', () => {
  const actual = jest.requireActual('../common/net/ssrf-guard');
  return { ...actual, safeFetch: jest.fn() };
});

const mockedSafeFetch = safeFetch as jest.MockedFunction<typeof safeFetch>;

function makeJob(
  data: Partial<{
    webhookId: string;
    targetUrl: string;
    secret: string;
    payload: any;
  }>,
) {
  return {
    id: 'job-1',
    data: {
      webhookId: 'wh-1',
      targetUrl: 'https://hooks.example.com/x',
      secret: 'a-signing-secret-1234',
      payload: { hello: 'world' },
      ...data,
    },
  } as unknown as Job<any, any, string>;
}

describe('WebhooksProcessor', () => {
  let processor: WebhooksProcessor;
  let webhookRepo: { update: jest.Mock };
  let deliveryRepo: { insert: jest.Mock; find: jest.Mock; delete: jest.Mock };

  beforeEach(async () => {
    webhookRepo = {
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    deliveryRepo = {
      insert: jest.fn().mockResolvedValue({}),
      find: jest.fn().mockResolvedValue([]),
      delete: jest.fn().mockResolvedValue({}),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WebhooksProcessor,
        { provide: ConfigService, useValue: { get: () => undefined } },
        { provide: getRepositoryToken(Webhook), useValue: webhookRepo },
        {
          provide: getRepositoryToken(WebhookDelivery),
          useValue: deliveryRepo,
        },
      ],
    }).compile();
    processor = module.get(WebhooksProcessor);
  });

  afterEach(() => jest.clearAllMocks());

  it('delivers on 2xx with a timestamped HMAC signature and records delivery tracking', async () => {
    mockedSafeFetch.mockResolvedValue({
      ok: true,
      status: 200,
      body: null,
    } as unknown as Response);

    const result = await processor.process(makeJob({}));

    expect(result).toEqual({ status: 200 });
    const [, init] = mockedSafeFetch.mock.calls[0];
    const headers = (init as any).headers;
    expect(headers['x-feeder-timestamp']).toMatch(/^\d+$/);
    expect(headers['x-feeder-signature']).toMatch(/^t=\d+,v1=[a-f0-9]{64}$/);
    expect(webhookRepo.update).toHaveBeenCalledWith('wh-1', {
      lastDeliveryAt: expect.any(Date),
      lastStatusCode: 200,
      lastError: null,
    });
  });

  it('throws on a non-2xx response so BullMQ retries and records status/error', async () => {
    mockedSafeFetch.mockResolvedValue({
      ok: false,
      status: 502,
      body: null,
    } as unknown as Response);

    await expect(processor.process(makeJob({}))).rejects.toThrow(/502/);
    expect(webhookRepo.update).toHaveBeenCalledWith('wh-1', {
      lastDeliveryAt: expect.any(Date),
      lastStatusCode: 502,
      lastError: expect.stringContaining('502'),
    });
  });

  it('discards (does not retry) a job blocked by the SSRF guard and records error', async () => {
    mockedSafeFetch.mockRejectedValue(
      new SsrfBlockedError('mysql resolves to blocked address 172.18.0.2'),
    );

    const result = await processor.process(
      makeJob({ targetUrl: 'http://169.254.169.254/' }),
    );
    expect(result).toEqual(expect.objectContaining({ blocked: true }));
    expect(webhookRepo.update).toHaveBeenCalledWith('wh-1', {
      lastDeliveryAt: expect.any(Date),
      lastStatusCode: null,
      lastError: 'Target could not be resolved or is not allowed',
    });
    // The owner reads the log, so it must not map the internal network.
    expect(JSON.stringify(deliveryRepo.insert.mock.calls)).not.toContain(
      '172.18.0.2',
    );
  });

  it('records network errors when safeFetch rejects', async () => {
    mockedSafeFetch.mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(processor.process(makeJob({}))).rejects.toThrow(
      'ECONNREFUSED',
    );
    expect(webhookRepo.update).toHaveBeenCalledWith('wh-1', {
      lastDeliveryAt: expect.any(Date),
      lastStatusCode: null,
      lastError: 'ECONNREFUSED',
    });
  });

  it('refuses a job with no signing secret', async () => {
    await expect(processor.process(makeJob({ secret: '' }))).rejects.toThrow(
      /signing secret/,
    );
    expect(mockedSafeFetch).not.toHaveBeenCalled();
  });

  it('decrypts an encrypted secret before signing, never using the ciphertext as the key', async () => {
    mockedSafeFetch.mockResolvedValue({
      ok: true,
      status: 200,
      body: null,
    } as unknown as Response);

    const plaintext = 'a-signing-secret-1234';
    const encrypted = encryptSecret(plaintext);
    expect(encrypted).not.toEqual(plaintext);
    const payload = { hello: 'world' };

    await processor.process(makeJob({ secret: encrypted, payload }));

    const [, init] = mockedSafeFetch.mock.calls[0];
    const headers = (init as any).headers;
    const timestamp = headers['x-feeder-timestamp'];
    const signed = headers['x-feeder-signature'].replace(/^t=\d+,v1=/, '');
    const body = `${timestamp}.${JSON.stringify(payload)}`;

    const expected = crypto
      .createHmac('sha256', plaintext)
      .update(body)
      .digest('hex');
    const wrong = crypto
      .createHmac('sha256', encrypted)
      .update(body)
      .digest('hex');

    expect(signed).toEqual(expected);
    expect(signed).not.toEqual(wrong);
  });

  describe('delivery log', () => {
    const respondWith = (status: number) =>
      mockedSafeFetch.mockResolvedValue({
        ok: status < 300,
        status,
        body: null,
      } as unknown as Response);

    const expectLogged = (row: Record<string, unknown>) => {
      expect(deliveryRepo.insert).toHaveBeenCalledTimes(1);
      expect(deliveryRepo.insert).toHaveBeenCalledWith({
        webhook: { id: 'wh-1' },
        durationMs: expect.any(Number),
        ...row,
      });
    };

    it('logs the status code of a delivery', async () => {
      respondWith(200);

      await processor.process(makeJob({}));

      expectLogged({ statusCode: 200, error: null });
    });

    it('logs a failed attempt without the target URL, which may carry a token', async () => {
      respondWith(500);

      await expect(
        processor.process(
          makeJob({ targetUrl: 'https://hooks.example.com/T0/s3cr3t' }),
        ),
      ).rejects.toThrow('500');

      expectLogged({
        statusCode: 500,
        error: expect.not.stringContaining('s3cr3t'),
      });
    });

    it('redacts URLs quoted by a network error and keeps its cause code', async () => {
      mockedSafeFetch.mockRejectedValue(
        new TypeError('fetch failed for https://hooks.example.com/T0/s3cr3t', {
          cause: Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }),
        }),
      );

      await expect(processor.process(makeJob({}))).rejects.toThrow();

      expectLogged({
        statusCode: null,
        error: 'fetch failed for [url] (ECONNREFUSED)',
      });
    });

    it('logs the attempt when the secret cannot be decrypted', async () => {
      await expect(
        processor.process(makeJob({ secret: 'v1.AAAA.AAAA.AAAA' })),
      ).rejects.toThrow();

      expectLogged({
        statusCode: null,
        error: 'Signing secret could not be decrypted',
      });
      expect(mockedSafeFetch).not.toHaveBeenCalled();
    });

    it('deletes what falls behind the newest 20', async () => {
      respondWith(200);
      deliveryRepo.find.mockResolvedValue([{ id: 'old-1' }, { id: 'old-2' }]);

      await processor.process(makeJob({}));

      expect(deliveryRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { webhook: { id: 'wh-1' } },
          order: { createdAt: 'DESC', id: 'DESC' },
          skip: 20,
        }),
      );
      expect(deliveryRepo.delete).toHaveBeenCalledWith(['old-1', 'old-2']);
    });

    it('does not turn a delivered webhook into a retry when the log fails', async () => {
      respondWith(200);
      deliveryRepo.insert.mockRejectedValue(new Error('db down'));

      await expect(processor.process(makeJob({}))).resolves.toEqual({
        status: 200,
      });
    });
  });
});
