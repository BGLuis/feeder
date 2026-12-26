import { BadRequestException, NotFoundException } from '@nestjs/common';
import { getQueueToken } from '@nestjs/bullmq';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { WebhooksService } from './webhooks.service';
import { Webhook } from './entities/webhook.entity';
import { WebhookDelivery } from './entities/webhook-delivery.entity';
import { isEncrypted, decryptSecret } from '../common/crypto/secret-box';

describe('WebhooksService', () => {
  let service: WebhooksService;
  let saved: Webhook | undefined;
  const repo = {
    save: jest.fn((w: Webhook) => {
      saved = w;
      return Promise.resolve({ ...w, id: 'w1' });
    }),
    find: jest.fn(),
    findOne: jest.fn(),
    delete: jest.fn(),
  };
  const deliveryRepo = { find: jest.fn() };
  const queue = { add: jest.fn() };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WebhooksService,
        { provide: getRepositoryToken(Webhook), useValue: repo },
        {
          provide: getRepositoryToken(WebhookDelivery),
          useValue: deliveryRepo,
        },
        { provide: getQueueToken('webhooks'), useValue: queue },
      ],
    }).compile();
    service = module.get(WebhooksService);
    saved = undefined;
  });

  afterEach(() => jest.clearAllMocks());

  it('encrypts the secret at rest and never returns it on create', async () => {
    const result = await service.create('u1', {
      url: 'https://hook.example',
      secret: 'super-secret-signing-key',
    });

    expect(saved).toBeDefined();
    expect(isEncrypted(saved!.secret)).toBe(true);
    expect(saved!.secret).not.toContain('super-secret-signing-key');
    expect(decryptSecret(saved!.secret)).toBe('super-secret-signing-key');
    expect(result).not.toHaveProperty('secret');
  });

  it('auto-generates and encrypts a secret when none is supplied', async () => {
    await service.create('u1', { url: 'https://hook.example' });

    expect(isEncrypted(saved!.secret)).toBe(true);
    expect(decryptSecret(saved!.secret)).toMatch(/^[a-f0-9]{64}$/);
  });

  it('strips the secret from every row returned by findAll', async () => {
    repo.find.mockResolvedValue([
      { id: 'w1', url: 'https://a', secret: 'v1.enc', isActive: true },
      { id: 'w2', url: 'https://b', secret: 'v1.enc', isActive: true },
    ]);

    const result = await service.findAll('u1');

    expect(result).toHaveLength(2);
    for (const w of result) {
      expect(w).not.toHaveProperty('secret');
    }
  });

  it('re-encrypts a rotated secret on update and does not return it', async () => {
    repo.findOne.mockResolvedValue({
      id: 'w1',
      url: 'https://hook.example',
      secret: 'v1.old',
      isActive: true,
    });

    const result = await service.update('u1', 'w1', {
      secret: 'a-rotated-secret-key',
    });

    expect(isEncrypted(saved!.secret)).toBe(true);
    expect(decryptSecret(saved!.secret)).toBe('a-rotated-secret-key');
    expect(result).not.toHaveProperty('secret');
  });

  describe('owned webhook', () => {
    const stored = {
      id: 'w1',
      url: 'https://hook.example',
      secret: 'v1.encrypted',
      isActive: true,
      payloadTemplate: '{"headline":"{{item.title}}","from":"{{feed.name}}"}',
    };

    beforeEach(() => {
      repo.findOne.mockImplementation(({ where }) =>
        Promise.resolve(
          where.id === 'w1' && where.user.id === 'owner' ? { ...stored } : null,
        ),
      );
    });

    it('queues exactly one dispatch job with the rendered template of the webhook', async () => {
      await service.sendTest('owner', 'w1');

      expect(queue.add).toHaveBeenCalledTimes(1);
      const [name, data] = queue.add.mock.calls[0];
      expect(name).toBe('dispatch');
      expect(data).toEqual({
        webhookId: 'w1',
        targetUrl: 'https://hook.example',
        secret: 'v1.encrypted',
        payload: {
          headline: expect.stringMatching(/test/i),
          from: expect.stringMatching(/\S/),
        },
      });
    });

    it('lets the owner test an inactive webhook before turning it on', async () => {
      repo.findOne.mockResolvedValue({ ...stored, isActive: false });

      await service.sendTest('owner', 'w1');

      expect(queue.add).toHaveBeenCalledTimes(1);
    });

    it("answers 404 and queues nothing for another user's webhook", async () => {
      await expect(service.sendTest('intruder', 'w1')).rejects.toThrow(
        NotFoundException,
      );
      expect(queue.add).not.toHaveBeenCalled();
    });

    it.each(['{"t": {{item.title}}', 'null'])(
      'rejects the test when no real article could be delivered with template %s',
      async (payloadTemplate) => {
        repo.findOne.mockResolvedValue({ ...stored, payloadTemplate });

        await expect(service.sendTest('owner', 'w1')).rejects.toThrow(
          BadRequestException,
        );
        expect(queue.add).not.toHaveBeenCalled();
      },
    );

    it('lists the deliveries of the owner, and answers 404 to anyone else', async () => {
      const rows = [{ id: 'd1', statusCode: 200 }];
      deliveryRepo.find.mockResolvedValue(rows);

      await expect(service.findDeliveries('owner', 'w1')).resolves.toBe(rows);

      deliveryRepo.find.mockClear();
      await expect(service.findDeliveries('intruder', 'w1')).rejects.toThrow(
        NotFoundException,
      );
      expect(deliveryRepo.find).not.toHaveBeenCalled();
    });
  });
});
