import { detectTrendingBursts, TrendingArticleInput } from './trending';

describe('Trending Topics / Burst Detection', () => {
  const now = new Date('2026-10-15T12:00:00Z');
  const hour = 3_600_000;
  const day = 24 * hour;

  it('fires when z >= 3.0 and distinctSources >= 3 in the recent window', () => {
    const articles: TrendingArticleInput[] = [];

    // 29 baseline days: occasional 0 or 1 source mentioning "quantum"
    for (let d = 1; d <= 29; d++) {
      if (d % 5 === 0) {
        articles.push({
          id: `base-${d}`,
          title: 'Quantum computing research update',
          sourceId: 'src-1',
          publishedAt: new Date(now.getTime() - d * day - 2 * hour),
        });
      }
      // Steady evergreen topic ("weather") appearing in 3 sources every single day
      for (let s = 1; s <= 3; s++) {
        articles.push({
          id: `steady-${d}-${s}`,
          title: 'Daily weather forecast report',
          sourceId: `src-${s}`,
          publishedAt: new Date(now.getTime() - d * day - 2 * hour),
        });
      }
    }

    // Recent 24h window: 5 distinct sources suddenly cover "quantum" (huge burst)
    for (let s = 1; s <= 5; s++) {
      articles.push({
        id: `recent-q-${s}`,
        title: 'Breakthrough quantum processor announced today',
        sourceId: `src-${s}`,
        publishedAt: new Date(now.getTime() - s * hour),
      });
    }
    // And "weather" stays at its usual 3 sources -> zScore ~ 0, must NOT fire
    for (let s = 1; s <= 3; s++) {
      articles.push({
        id: `recent-w-${s}`,
        title: 'Daily weather forecast report',
        sourceId: `src-${s}`,
        publishedAt: new Date(now.getTime() - s * hour),
      });
    }

    const bursts = detectTrendingBursts(articles, { now, windowHours: 24 });
    const quantum = bursts.find((b) => b.term === 'quantum');
    const weather = bursts.find((b) => b.term === 'weather');

    expect(quantum).toBeDefined();
    expect(quantum!.zScore).toBeGreaterThanOrEqual(3.0);
    expect(quantum!.sourcesCount).toBe(5);
    expect(quantum!.burstMultiplier).toBeGreaterThan(10);
    expect(quantum!.windowHours).toBe(24);

    // Steady topic must not trigger burst
    expect(weather).toBeUndefined();
  });

  it('blocks single-source spam even if one source publishes 20 articles in recent window', () => {
    const articles: TrendingArticleInput[] = [];

    for (let i = 0; i < 20; i++) {
      articles.push({
        id: `spam-${i}`,
        title: 'Hyperlocal promo gadget sale',
        sourceId: 'src-spammer',
        publishedAt: new Date(now.getTime() - i * 1_800_000),
      });
    }

    const bursts = detectTrendingBursts(articles, { now, windowHours: 24 });
    expect(bursts.find((b) => b.term === 'gadget')).toBeUndefined();
  });

  it('does not fire when distinctSources < 3', () => {
    const articles: TrendingArticleInput[] = [
      {
        id: 'a1',
        title: 'Rare asteroid flyby observed',
        sourceId: 'src-1',
        publishedAt: new Date(now.getTime() - hour),
      },
      {
        id: 'a2',
        title: 'Rare asteroid flyby observed tonight',
        sourceId: 'src-2',
        publishedAt: new Date(now.getTime() - 2 * hour),
      },
    ];

    const bursts = detectTrendingBursts(articles, { now, windowHours: 24 });
    expect(bursts).toEqual([]);
  });
});
