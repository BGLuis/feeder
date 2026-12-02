import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { IntelligenceController } from './intelligence.controller';
import { IntelligenceService } from './intelligence.service';

describe('IntelligenceController', () => {
  let app: INestApplication;
  let service: {
    getTrending: jest.Mock;
    getCluster: jest.Mock;
    getModelStatus: jest.Mock;
    resetModel: jest.Mock;
  };

  beforeEach(async () => {
    service = {
      getTrending: jest.fn().mockResolvedValue([
        {
          id: 't1',
          term: 'quantum',
          zScore: 4.5,
          burstMultiplier: 8,
          sourcesCount: 4,
          windowHours: 24,
        },
      ]),
      getCluster: jest.fn().mockResolvedValue({
        clusterId: '123e4567-e89b-12d3-a456-426614174000',
        topicLabel: 'Quantum Breakthrough',
        articleCount: 2,
        sourceNames: ['TechCrunch', 'Reuters'],
        articles: [],
      }),
      getModelStatus: jest.fn().mockResolvedValue({
        relevantCount: 4,
        clickbaitCount: 2,
        isActive: true,
      }),
      resetModel: jest.fn().mockResolvedValue({
        success: true,
        reset: true,
        relevantCount: 0,
        clickbaitCount: 0,
        isActive: false,
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [IntelligenceController],
      providers: [{ provide: IntelligenceService, useValue: service }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (ctx: any) => {
          ctx.switchToHttp().getRequest().user = { id: 'user-1' };
          return true;
        },
      })
      .compile();

    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('GET /intelligence/trending returns active trending bursts', async () => {
    const res = await request(app.getHttpServer())
      .get('/intelligence/trending')
      .expect(200);

    expect(service.getTrending).toHaveBeenCalled();
    expect(res.body).toHaveLength(1);
    expect(res.body[0].term).toBe('quantum');
  });

  it('GET /intelligence/clusters/:clusterId validates UUID and delegates to service', async () => {
    await request(app.getHttpServer())
      .get('/intelligence/clusters/not-a-uuid')
      .expect(400);

    const validUuid = '123e4567-e89b-12d3-a456-426614174000';
    const res = await request(app.getHttpServer())
      .get(`/intelligence/clusters/${validUuid}`)
      .expect(200);

    expect(service.getCluster).toHaveBeenCalledWith('user-1', validUuid);
    expect(res.body.topicLabel).toBe('Quantum Breakthrough');
  });

  it('GET /intelligence/model-status returns classifier status for current user', async () => {
    const res = await request(app.getHttpServer())
      .get('/intelligence/model-status')
      .expect(200);

    expect(service.getModelStatus).toHaveBeenCalledWith('user-1');
    expect(res.body).toEqual({
      relevantCount: 4,
      clickbaitCount: 2,
      isActive: true,
    });
  });

  it('POST /intelligence/model-reset resets classifier for current user', async () => {
    const res = await request(app.getHttpServer())
      .post('/intelligence/model-reset')
      .expect(201);

    expect(service.resetModel).toHaveBeenCalledWith('user-1');
    expect(res.body.reset).toBe(true);
    expect(res.body.isActive).toBe(false);
  });
});
