import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import {
  ArticleRetentionService,
  RETENTION_BATCH_SIZE,
} from './article-retention.service';

// Which rows are deleted is covered on MySQL by test/article-retention.e2e-spec.ts.
describe('ArticleRetentionService', () => {
  const query = jest.fn();
  const transaction = jest.fn();

  const run = (days: number) =>
    new ArticleRetentionService(
      { query, transaction } as unknown as DataSource,
      { get: () => days } as unknown as ConfigService,
    ).deleteOldArticles();

  const expired = (count: number) =>
    query
      .mockResolvedValueOnce([{ sourceId: 'src-1' }])
      .mockResolvedValueOnce(
        Array.from({ length: count }, (_, i) => ({ id: `article-${i}` })),
      );

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-31T00:00:00Z') });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.resetAllMocks();
    jest.restoreAllMocks();
  });

  it('does not touch the database when retention is 0', async () => {
    await expect(run(0)).resolves.toBe(0);

    expect(query).not.toHaveBeenCalled();
  });

  it('looks for articles published before the window', async () => {
    expired(0);

    await run(90);

    expect(query).toHaveBeenLastCalledWith(expect.any(String), [
      'src-1',
      100,
      new Date('2026-10-02T00:00:00Z'),
      new Date('2026-10-02T00:00:00Z'),
    ]);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('visits each batch once, even when none of its articles can be deleted', async () => {
    expired(RETENTION_BATCH_SIZE * 2 + 1);
    transaction.mockResolvedValue(0);

    await expect(run(90)).resolves.toBe(0);

    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it('logs how many articles were deleted', async () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockReturnValue();
    expired(RETENTION_BATCH_SIZE + 1);
    transaction
      .mockResolvedValueOnce(RETENTION_BATCH_SIZE)
      .mockResolvedValueOnce(1);

    await run(90);

    expect(log.mock.calls).toEqual([
      ['Deleted 501 articles older than 90 days'],
    ]);
  });

  it('goes on to the next source when one fails', async () => {
    const error = jest.spyOn(Logger.prototype, 'error').mockReturnValue();
    query
      .mockResolvedValueOnce([{ sourceId: 'src-1' }, { sourceId: 'src-2' }])
      .mockResolvedValue([{ id: 'article-1' }]);
    transaction
      .mockRejectedValueOnce(new Error('Lock wait timeout exceeded'))
      .mockResolvedValueOnce(1);

    await expect(run(90)).resolves.toBe(1);

    expect(error).toHaveBeenCalledTimes(1);
  });
});
