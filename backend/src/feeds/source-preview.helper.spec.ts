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

  it('previews the newest items of a feed that lists the oldest first', async () => {
    const items = [1, 2, 3, 4, 5]
      .map(
        (day) =>
          `<item><title>${day}</title><pubDate>2026-01-0${day}T10:00:00-07:00</pubDate></item>`,
      )
      .join('');
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(`<rss version="2.0"><channel>${items}</channel></rss>`),
      );

    const result = await runTestSource(
      { url: 'https://feed.example/rss' },
      SourceType.RSS,
      'feed.example',
    );

    expect(result.items.map((item) => item.title)).toEqual(['5', '4', '3']);
  });

  it('ignores an address with a very long host in an API answer', async () => {
    const host = Array.from({ length: 1_000_000 }, (_, i) =>
      String.fromCharCode(0x4e00 + (i % 20_000)),
    ).join('');
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ title: 'A', url: `https://${host}/` }])),
      );

    const start = performance.now();
    const result = await runTestSource(
      { url: 'https://api.example/items', apiConfig: {} },
      SourceType.API,
      'api.example',
    );
    expect(performance.now() - start).toBeLessThan(3_000);
    expect(result.items).toEqual([
      expect.objectContaining({ title: 'A', url: 'https://api.example/items' }),
    ]);
  });
});
