import { clearFaviconCache, fetchSiteFavicon } from './favicon.helper';
import * as ssrf from '../common/net/ssrf-guard';

describe('favicon.helper', () => {
  beforeEach(() => {
    clearFaviconCache();
    jest.restoreAllMocks();
  });

  it('rejects private/localhost URLs via SSRF guard', async () => {
    await expect(fetchSiteFavicon('http://127.0.0.1/feed.xml')).rejects.toThrow(
      ssrf.SsrfBlockedError,
    );
  });

  it('fetches /favicon.ico and caches it by origin', async () => {
    const icoBytes = new Uint8Array([0, 0, 1, 0, 1, 0]);
    const safeFetchSpy = jest.spyOn(ssrf, 'safeFetch').mockResolvedValueOnce(
      new Response(icoBytes, {
        status: 200,
        headers: { 'content-type': 'image/x-icon' },
      }),
    );
    jest
      .spyOn(ssrf, 'assertUrlAllowed')
      .mockResolvedValue(new URL('https://example.com'));

    const first = await fetchSiteFavicon('https://example.com/blog/rss.xml');
    const second = await fetchSiteFavicon('https://example.com/other');

    expect(first?.contentType).toBe('image/x-icon');
    expect(first?.buffer.byteLength).toBe(6);
    expect(second?.contentType).toBe('image/x-icon');
    expect(safeFetchSpy).toHaveBeenCalledTimes(1);
  });

  it('falls back to HTML <link rel="icon"> discovery when /favicon.ico returns 404', async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
    jest
      .spyOn(ssrf, 'assertUrlAllowed')
      .mockResolvedValue(new URL('https://news.example.org'));
    const safeFetchSpy = jest
      .spyOn(ssrf, 'safeFetch')
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(
        new Response(
          '<html><head><link rel="icon" href="/assets/logo.png"></head></html>',
          { status: 200, headers: { 'content-type': 'text/html' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(pngBytes, {
          status: 200,
          headers: { 'content-type': 'application/octet-stream' },
        }),
      );

    const asset = await fetchSiteFavicon('https://news.example.org/rss');
    expect(asset?.contentType).toBe('image/png');
    expect(safeFetchSpy).toHaveBeenCalledTimes(3);
  });

  const longHost = Array.from({ length: 170_000 }, (_, i) =>
    String.fromCharCode(0x4e00 + (i % 20_000)),
  ).join('');

  it.each([
    ['unclosed link tags', '<link '.repeat((512 * 1024) / 6)],
    ['a very long host', `<link rel="icon" href="https://${longHost}/">`],
  ])('gives up on a page with %s at once', async (_name, page) => {
    jest
      .spyOn(ssrf, 'assertUrlAllowed')
      .mockResolvedValue(new URL('https://hostile.example/'));
    jest
      .spyOn(ssrf, 'safeFetch')
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(
        new Response(page, {
          headers: { 'content-type': 'text/html' },
        }),
      );

    const start = performance.now();
    await expect(
      fetchSiteFavicon('https://hostile.example/'),
    ).resolves.toBeNull();
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});
