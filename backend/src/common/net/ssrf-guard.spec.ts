import { promises as dns } from 'node:dns';
import {
  assertUrlAllowed,
  isBlockedIp,
  isSyntacticallySafeUrl,
  safeFetch,
  SafeUrlConstraint,
  SsrfBlockedError,
} from './ssrf-guard';

describe('ssrf-guard', () => {
  describe('isBlockedIp', () => {
    it.each([
      ['127.0.0.1', true],
      ['10.1.2.3', true],
      ['172.16.9.9', true],
      ['192.168.0.5', true],
      ['169.254.169.254', true], // cloud metadata
      ['0.0.0.0', true],
      ['::1', true],
      ['fd00::1', true],
      ['fe80::1', true],
      ['::', true],
      ['fe81::1', true],
      ['fec0::1', true],
      ['ff02::1', true],
      ['::ffff:127.0.0.1', true],
      ['::ffff:7f00:1', true],
      ['0:0:0:0:0:ffff:a9fe:a9fe', true],
      ['::7f00:1', true], // IPv4-compatible
      ['::ffff:0:7f00:1', true], // IPv4-translated
      ['64:ff9b::7f00:1', true], // NAT64
      ['64:ff9b::a9fe:a9fe', true],
      ['64:ff9b:1::1', true], // local-use NAT64
      ['2002:7f00:1::', true], // 6to4
      ['2001::1', true], // Teredo
      ['::ffff:808:808', false],
      ['64:ff9b::808:808', false],
      ['2606:4700:4700::1111', false],
      ['8.8.8.8', false],
      ['1.1.1.1', false],
      ['not-an-ip', true],
    ])('%s -> blocked=%s', (ip, expected) => {
      expect(isBlockedIp(ip)).toBe(expected);
    });
  });

  describe('isSyntacticallySafeUrl', () => {
    it('rejects non-http schemes, localhost and literal private IPs', () => {
      expect(isSyntacticallySafeUrl('file:///etc/passwd')).toBe(false);
      expect(isSyntacticallySafeUrl('http://localhost/x')).toBe(false);
      expect(isSyntacticallySafeUrl('http://127.0.0.1/x')).toBe(false);
      expect(isSyntacticallySafeUrl('http://169.254.169.254/')).toBe(false);
      expect(isSyntacticallySafeUrl('http://[::ffff:127.0.0.1]/')).toBe(false);
      expect(isSyntacticallySafeUrl('http://[::ffff:10.0.0.1]/')).toBe(false);
      expect(isSyntacticallySafeUrl('https://example.com/feed.xml')).toBe(true);
    });

    it('rejects a very long host before the slow conversion to ASCII', () => {
      const host = Array.from({ length: 150_000 }, (_, i) =>
        String.fromCharCode(0x4e00 + (i % 20_000)),
      ).join('');
      const start = performance.now();
      expect(isSyntacticallySafeUrl(`https://${host}.example/`)).toBe(false);
      expect(performance.now() - start).toBeLessThan(200);
    });
  });

  describe('SafeUrlConstraint', () => {
    it('mirrors isSyntacticallySafeUrl', () => {
      const c = new SafeUrlConstraint();
      expect(c.validate('https://example.com')).toBe(true);
      expect(c.validate('http://10.0.0.1')).toBe(false);
      expect(c.validate(123)).toBe(false);
    });
  });

  describe('assertUrlAllowed', () => {
    afterEach(() => jest.restoreAllMocks());

    it('throws for a host that resolves to a private address', async () => {
      jest
        .spyOn(dns, 'lookup')
        // @ts-expect-error partial mock
        .mockResolvedValue([{ address: '10.0.0.7', family: 4 }]);
      await expect(
        assertUrlAllowed('http://evil.example'),
      ).rejects.toBeInstanceOf(SsrfBlockedError);
    });

    it('allows a host that resolves to a public address', async () => {
      jest
        .spyOn(dns, 'lookup')
        // @ts-expect-error partial mock
        .mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
      await expect(
        assertUrlAllowed('https://example.com/feed'),
      ).resolves.toBeInstanceOf(URL);
    });

    it('honours the allowlist without resolving DNS', async () => {
      const spy = jest.spyOn(dns, 'lookup');
      await expect(
        assertUrlAllowed('http://mysql:3306/', 'mysql,localhost'),
      ).resolves.toBeInstanceOf(URL);
      expect(spy).not.toHaveBeenCalled();
    });

    it('rejects non-http schemes outright', async () => {
      await expect(
        assertUrlAllowed('ftp://example.com'),
      ).rejects.toBeInstanceOf(SsrfBlockedError);
    });
  });

  describe('safeFetch', () => {
    afterEach(() => jest.restoreAllMocks());

    it('sends cache validators only to the URL they belong to', async () => {
      const fetchSpy = jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(null, {
            status: 301,
            headers: { location: 'http://new.example/rss' },
          }),
        )
        .mockResolvedValueOnce(new Response('<rss/>'));

      await safeFetch(
        'http://old.example/rss',
        {
          headers: {
            accept: 'text/xml',
            'If-None-Match': '"v1"',
            'If-Modified-Since': 'Wed, 21 Oct 2026 07:28:00 GMT',
          },
        },
        'old.example,new.example',
      );

      const [first, second] = fetchSpy.mock.calls.map(
        ([, init]) => new Headers(init?.headers),
      );
      expect(first.get('if-none-match')).toBe('"v1"');
      expect(first.get('if-modified-since')).not.toBeNull();
      expect(second.get('if-none-match')).toBeNull();
      expect(second.get('if-modified-since')).toBeNull();
      expect(second.get('accept')).toBe('text/xml');
    });
  });

  describe('safeFetch credentials', () => {
    const headers = {
      Authorization: 'Bearer t',
      'X-Api-Key': 'k',
      Cookie: 'c=1',
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'x-feeder-signature': 't=1,v1=ab',
      'x-feeder-timestamp': '1',
    };

    beforeEach(() => {
      jest
        .spyOn(dns, 'lookup')
        // @ts-expect-error partial mock
        .mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
    });
    afterEach(() => jest.restoreAllMocks());

    const follow = async (...locations: string[]) => {
      const fetchMock = jest.spyOn(global, 'fetch');
      for (const location of locations) {
        fetchMock.mockResolvedValueOnce(
          new Response(null, { status: 307, headers: { location } }),
        );
      }
      fetchMock.mockResolvedValueOnce(new Response('ok'));
      await safeFetch('https://api.example/v1', {
        method: 'POST',
        headers,
        body: '{}',
      });
      return fetchMock.mock.calls.map(([url, init]) => ({
        url,
        method: init?.method,
        body: init?.body,
        headers: Object.fromEntries(new Headers(init?.headers)),
      }));
    };

    const all = Object.fromEntries(new Headers(headers));
    const withoutCredentials = {
      accept: 'application/json',
      'content-type': 'application/json',
      'x-feeder-signature': 't=1,v1=ab',
      'x-feeder-timestamp': '1',
    };

    it('keeps the credentials on a redirect inside the same origin', async () => {
      const calls = await follow('/v2');
      expect(calls[1].url).toBe('https://api.example/v2');
      expect(calls[1].headers).toEqual(all);
    });

    it.each([
      ['another host', 'https://evil.example/'],
      ['another port', 'https://api.example:8443/'],
      ['plain http', 'http://api.example/'],
    ])('does not send the credentials to %s', async (_name, location) => {
      const calls = await follow(location);
      expect(calls[0].headers).toEqual(all);
      expect(calls[1]).toEqual({
        url: location,
        method: 'POST',
        body: '{}',
        headers: withoutCredentials,
      });
    });

    it('does not send them later, on a redirect inside the other origin', async () => {
      const calls = await follow('https://evil.example/', '/2');
      expect(calls[2].url).toBe('https://evil.example/2');
      expect(calls[2].headers).toEqual(withoutCredentials);
    });

    it('does not give them back when another origin redirects to the first', async () => {
      const calls = await follow(
        'https://evil.example/',
        'https://api.example/chosen-by-evil',
      );
      expect(calls[2].headers).toEqual(withoutCredentials);
    });

    it('checks the address of every hop', async () => {
      await expect(follow('http://[::ffff:127.0.0.1]/')).rejects.toBeInstanceOf(
        SsrfBlockedError,
      );
    });
  });
});
