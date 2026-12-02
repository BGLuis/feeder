import {
  classifyArticle,
  extractArticleFeatures,
  LabeledArticleSample,
  trainUserClassifier,
} from './classifier';

describe('Clickbait Filter & For You Classifier', () => {
  const trainingSamples: LabeledArticleSample[] = [
    {
      title: 'PostgreSQL 18 performance benchmarks on NVMe RAID arrays',
      sourceId: 'src-eng',
      tags: ['databases', 'engineering'],
      feedback: 'RELEVANT',
    },
    {
      title: 'Rust memory safety patterns in Linux kernel drivers',
      sourceId: 'src-eng',
      tags: ['rust', 'systems'],
      feedback: 'RELEVANT',
    },
    {
      title: 'Distributed consensus algorithms explained with benchmarks',
      sourceId: 'src-eng',
      tags: ['architecture', 'engineering'],
      feedback: 'RELEVANT',
    },
    {
      title: "YOU WON'T BELIEVE WHAT THIS CEO DID NEXT!!",
      sourceId: 'src-tabloid',
      tags: ['gossip'],
      feedback: 'CLICKBAIT',
    },
    {
      title: '10 SHOCKING tricks doctors hate?! Click to see #7...',
      sourceId: 'src-tabloid',
      tags: ['viral'],
      feedback: 'CLICKBAIT',
    },
    {
      title: 'BREAKING!! Mind-blowing secret they hid from you?!',
      sourceId: 'src-tabloid',
      tags: ['viral'],
      feedback: 'CLICKBAIT',
    },
  ];

  it('extracts title word/bigram, punctuation, uppercase ratio, source, and tag features', () => {
    const feats = extractArticleFeatures({
      title: '10 SHOCKING secrets revealed?!',
      sourceId: 'src-1',
      tags: ['Viral'],
      autoTags: ['Tech'],
    });

    expect(feats).toContain('w:shocking');
    expect(feats).toContain('bg:shocking_secrets');
    expect(feats).toContain('punct:exclaim');
    expect(feats).toContain('punct:question');
    expect(feats).toContain('punct:multi_punct');
    expect(feats).toContain('punct:listicle_lead');
    expect(feats).toContain('caps:allcaps_word');
    expect(feats).toContain('src:src-1');
    expect(feats).toContain('tag:viral');
    expect(feats).toContain('tag:tech');
  });

  it('trains active per-user classifier and distinguishes relevant technical posts from clickbait', () => {
    const model = trainUserClassifier(trainingSamples);

    expect(model.relevantCount).toBe(3);
    expect(model.clickbaitCount).toBe(3);
    expect(model.isActive).toBe(true);

    const relevantResult = classifyArticle(model, {
      title: 'PostgreSQL query planner benchmarks and engineering notes',
      sourceId: 'src-eng',
      tags: ['engineering'],
    });
    const clickbaitResult = classifyArticle(model, {
      title: '7 SHOCKING secrets revealed!! You must see this?!',
      sourceId: 'src-tabloid',
      tags: ['viral'],
    });

    expect(relevantResult.isClickbait).toBe(false);
    expect(relevantResult.relevanceScore).toBeGreaterThan(0.7);
    expect(clickbaitResult.isClickbait).toBe(true);
    expect(clickbaitResult.relevanceScore).toBeLessThan(0.3);
  });

  it('stays inactive and returns neutral 0.5 score until both RELEVANT and CLICKBAIT examples exist', () => {
    const onlyRelevant = trainUserClassifier(trainingSamples.slice(0, 2));
    expect(onlyRelevant.isActive).toBe(false);
    expect(onlyRelevant.relevantCount).toBe(2);
    expect(onlyRelevant.clickbaitCount).toBe(0);

    const score = classifyArticle(onlyRelevant, {
      title: 'SHOCKING CLICKBAIT?!',
    });
    expect(score).toEqual({ relevanceScore: 0.5, isClickbait: false });
  });
});
