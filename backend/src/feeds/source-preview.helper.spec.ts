import { runTestSource } from './source-preview.helper';
import { SourceType } from './entities/source.entity';

describe('runTestSource', () => {
  afterEach(() => jest.restoreAllMocks());

  it('previews a feed whose tags are never closed without holding the process', async () => {
    const description = '<'.repeat(256 * 1024);
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          `<rss version="2.0"><channel><item><title>A</title><description><![CDATA[${description}]]></description></item></channel></rss>`,
        ),
      );

    const start = performance.now();
    const result = await runTestSource(
      { url: 'https://feed.example/rss' },
      SourceType.RSS,
      'feed.example',
    );
    expect(performance.now() - start).toBeLessThan(3_000);
    expect(result).toMatchObject({ ok: true, items: [{ title: 'A' }] });
  });
});
