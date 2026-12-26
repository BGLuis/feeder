import {
  ClusterCandidate,
  computeSimHash,
  deriveTopicLabel,
  hammingDistance,
  isNearDuplicate,
  matchArticleToCluster,
  selectRepresentativeArticle,
} from './clustering';

describe('Clustering & SimHash Algorithm', () => {
  describe('computeSimHash & hammingDistance', () => {
    it('returns identical 64-bit hex hash (distance 0) for identical texts', () => {
      const text =
        'OpenAI launches new reasoning model with faster inference and lower API cost';
      const h1 = computeSimHash(text);
      const h2 = computeSimHash(text);

      expect(h1).toMatch(/^[0-9a-f]{16}$/);
      expect(h2).toBe(h1);
      expect(hammingDistance(h1, h2)).toBe(0);
      expect(isNearDuplicate(h1, h2)).toBe(true);
    });

    it('produces very small Hamming distance (<= 4) for near-exact duplicate articles with minor edits', () => {
      const baseArticle =
        'European Central Bank cuts benchmark interest rate by 25 basis points amid cooling inflation across the eurozone economy. ' +
        'Policymakers noted that core consumer prices decelerated for the fourth consecutive month while manufacturing output remained subdued across Germany and France. ' +
        'Economists across Frankfurt and London largely anticipated the monetary easing decision ahead of quarterly growth revisions and updated fiscal projections. ' +
        'Bond yields declined slightly following the morning announcement as investors priced in gradual policy normalization over the coming year.';
      const minorEdit = `${baseArticle} Updated.`;
      const hA = computeSimHash(baseArticle);
      const hB = computeSimHash(minorEdit);

      expect(hammingDistance(hA, hB)).toBeLessThanOrEqual(4);
      expect(isNearDuplicate(hA, hB)).toBe(true);
    });

    it('produces large Hamming distance for completely unrelated articles', () => {
      const tech =
        'Kubernetes 1.32 introduces sidecar container lifecycle improvements for distributed microservices.';
      const sports =
        'Flamengo defeats Palmeiras in Maracana stadium during dramatic Brazilian championship final match.';
      const h1 = computeSimHash(tech);
      const h2 = computeSimHash(sports);

      expect(hammingDistance(h1, h2)).toBeGreaterThan(10);
      expect(isNearDuplicate(h1, h2)).toBe(false);
    });
  });

  describe('matchArticleToCluster', () => {
    const now = new Date('2026-10-01T12:00:00Z');

    it('matches rewritten news from another source via TF-IDF cosine similarity (> 0.65)', () => {
      const target: ClusterCandidate = {
        id: 'art-new',
        title: 'Apple unveils M5 MacBook Pro with OLED display and faster GPU',
        content:
          'Apple announced the new M5 MacBook Pro featuring an OLED display, faster neural engine GPU cores, and longer battery life for developers.',
        sourceId: 'src-verge',
        sourceName: 'The Verge',
        publishedAt: now,
      };

      const candidates: ClusterCandidate[] = [
        {
          id: 'art-1',
          title:
            'Apple announces M5 MacBook Pro featuring OLED display and faster GPU',
          content:
            'Apple unveiled the M5 MacBook Pro today with an OLED display, upgraded GPU cores, and improved battery life targeting pro developers.',
          sourceId: 'src-techcrunch',
          sourceName: 'TechCrunch',
          publishedAt: new Date(now.getTime() - 2 * 3_600_000),
          clusterId: 'cluster-apple-m5',
        },
        {
          id: 'art-2',
          title: 'Brazil exports hit record soybean volume in September',
          content:
            'Agricultural shipments through Santos port reached unprecedented monthly tonnage.',
          sourceId: 'src-reuters',
          sourceName: 'Reuters',
          publishedAt: new Date(now.getTime() - 3 * 3_600_000),
          clusterId: 'cluster-soy',
        },
      ];

      const match = matchArticleToCluster(target, candidates);
      expect(match.matched).toBe(true);
      expect(match.matchedArticleId).toBe('art-1');
      expect(match.clusterId).toBe('cluster-apple-m5');
      expect(match.cosineSimilarity).toBeGreaterThan(0.65);
    });

    it('ignores candidates outside the 72-hour rolling window', () => {
      const target: ClusterCandidate = {
        id: 'art-new',
        title: 'SpaceX Starship orbital flight test succeeds over Indian Ocean',
        content:
          'SpaceX completed its Starship orbital flight test and booster catch maneuver.',
        sourceId: 'src-a',
        sourceName: 'Source A',
        publishedAt: now,
      };

      const oldCandidate: ClusterCandidate = {
        id: 'art-old',
        title: 'SpaceX Starship orbital flight test succeeds over Indian Ocean',
        content:
          'SpaceX completed its Starship orbital flight test and booster catch maneuver.',
        sourceId: 'src-b',
        sourceName: 'Source B',
        publishedAt: new Date(now.getTime() - 80 * 3_600_000), // 80h ago (> 72h)
        clusterId: 'cluster-old',
      };

      const match = matchArticleToCluster(target, [oldCandidate]);
      expect(match.matched).toBe(false);
    });

    it('does not cluster unrelated articles below the 0.65 cosine threshold', () => {
      const target: ClusterCandidate = {
        id: 'art-new',
        title:
          'PostgreSQL 18 adds asynchronous IO subsystem for faster queries',
        content:
          'Database engineers benchmarked significant latency reductions on NVMe drives.',
        sourceId: 'src-a',
        sourceName: 'Source A',
        publishedAt: now,
      };

      const unrelated: ClusterCandidate = {
        id: 'art-other',
        title: 'Central Bank raises interest rates to curb inflation',
        content:
          'Monetary policy committee voted unanimously to tighten credit conditions.',
        sourceId: 'src-b',
        sourceName: 'Source B',
        publishedAt: new Date(now.getTime() - 3_600_000),
      };

      const match = matchArticleToCluster(target, [unrelated]);
      expect(match.matched).toBe(false);
      expect(match.cosineSimilarity).toBeLessThanOrEqual(0.65);
    });
  });

  describe('selectRepresentativeArticle & deriveTopicLabel', () => {
    it('picks longest-content article as representative and derives clean topic label', () => {
      const a: ClusterCandidate = {
        id: 'a1',
        title: 'EU passes AI transparency rules',
        content: 'Short summary.',
        sourceId: 's1',
        sourceName: 'S1',
        publishedAt: new Date('2026-10-01T10:00:00Z'),
      };
      const b: ClusterCandidate = {
        id: 'a2',
        title: 'European Union approves landmark AI transparency regulation',
        content:
          'Lawmakers in Brussels finalized sweeping transparency rules for foundation models, requiring public disclosure of training data summaries and safety audits.',
        sourceId: 's2',
        sourceName: 'S2',
        publishedAt: new Date('2026-10-01T11:00:00Z'),
      };

      expect(selectRepresentativeArticle([a, b]).id).toBe('a2');
      const label = deriveTopicLabel([a, b]);
      expect(label.length).toBeGreaterThan(5);
    });

    it('labels a large cluster of unrelated titles in linear time', () => {
      const articles = Array.from({ length: 10_000 }, (_, i) => ({
        title: Array.from({ length: 10 }, (_, j) => `w${i * 10 + j}`).join(' '),
      }));
      const start = performance.now();
      deriveTopicLabel(articles);
      expect(performance.now() - start).toBeLessThan(1_000);
    });

    it('prefers the earliest article when lengths tie, and reads each content once', () => {
      let reads = 0;
      const articles = Array.from({ length: 50 }, (_, i) => ({
        id: `a${i}`,
        title: 'Title',
        get content() {
          reads++;
          return '<p>Same text</p>';
        },
        sourceId: 's1',
        sourceName: 'S1',
        publishedAt: new Date(Date.UTC(2026, 9, 1, 0, (i + 25) % 50)),
      }));

      expect(selectRepresentativeArticle(articles).id).toBe('a25');
      expect(reads).toBe(articles.length);
    });
  });
});
