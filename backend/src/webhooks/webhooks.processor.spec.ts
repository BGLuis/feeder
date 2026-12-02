import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import * as crypto from 'crypto';
import { WebhooksProcessor } from './webhooks.processor';
import { Webhook } from './entities/webhook.entity';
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

  beforeEach(async () => {
    webhookRepo = {
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WebhooksProcessor,
        { provide: ConfigService, useValue: { get: () => undefined } },
        { provide: getRepositoryToken(Webhook), useValue: webhookRepo },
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
    mockedSafeFetch.mockRejectedValue(new SsrfBlockedError('blocked address'));

    const result = await processor.process(
      makeJob({ targetUrl: 'http://169.254.169.254/' }),
    );
    expect(result).toEqual(expect.objectContaining({ blocked: true }));
    expect(webhookRepo.update).toHaveBeenCalledWith('wh-1', {
      lastDeliveryAt: expect.any(Date),
      lastStatusCode: null,
      lastError: expect.stringContaining('blocked address'),
    });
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
});
