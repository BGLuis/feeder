import { Test, TestingModule } from '@nestjs/testing';
import { IntelligenceProcessor } from './intelligence.processor';
import { IntelligenceService } from './intelligence.service';

describe('IntelligenceProcessor', () => {
  let processor: IntelligenceProcessor;
  let service: {
    processArticle: jest.Mock;
    refreshTrendingTopics: jest.Mock;
  };

  beforeEach(async () => {
    service = {
      processArticle: jest
        .fn()
        .mockResolvedValue({ id: 'art-1', clusterId: 'cluster-1' }),
      refreshTrendingTopics: jest.fn().mockResolvedValue([{ term: 'ai' }]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        IntelligenceProcessor,
        { provide: IntelligenceService, useValue: service },
      ],
    }).compile();

    processor = module.get<IntelligenceProcessor>(IntelligenceProcessor);
  });

  it('processes an article job and refreshes trending topics', async () => {
    const res = await processor.process({
      id: 'job-1',
      name: 'process-article',
      data: { articleId: 'art-1', sourceId: 'src-1' },
    } as any);

    expect(service.processArticle).toHaveBeenCalledWith('art-1');
    expect(service.refreshTrendingTopics).toHaveBeenCalled();
    expect(res).toEqual({
      processed: true,
      articleId: 'art-1',
      clusterId: 'cluster-1',
    });
  });

  it('handles refresh-trending jobs directly', async () => {
    const res = await processor.process({
      id: 'job-2',
      name: 'refresh-trending',
      data: { windowHours: 12 },
    } as any);

    expect(service.refreshTrendingTopics).toHaveBeenCalledWith(12);
    expect(service.processArticle).not.toHaveBeenCalled();
    expect(res).toEqual({ refreshed: 1 });
  });

  it('skips cleanly when articleId is missing', async () => {
    const res = await processor.process({
      id: 'job-3',
      name: 'process-article',
      data: {},
    } as any);

    expect(res).toEqual({ skipped: true });
    expect(service.processArticle).not.toHaveBeenCalled();
  });
});
