import { promises as dns } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import {
  registerDecorator,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { isUrlTooLong } from './url-length';

/**
 * SSRF protection for user-supplied URLs (feed sources and outbound webhooks).
 *
 * Two layers:
 *  - `SafeUrlConstraint` / `@IsSafeUrl()` — synchronous DTO-time check: only
 *    http/https, and reject URLs whose host is a literal address in a private /
 *    loopback / link-local range.
 *  - `assertUrlAllowed()` — authoritative runtime check performed immediately
 *    before each fetch and re-run for every redirect hop: resolves DNS and
 *    rejects if ANY resolved address falls in a blocked range.
 *
 * `SSRF_ALLOWED_HOSTS` (CSV) lets dev/self-host setups whitelist hostnames such
 * as `localhost` or the docker service name `mysql`.
 */

export class SsrfBlockedError extends Error {
  constructor(reason: string) {
    super(`URL rejected by SSRF guard: ${reason}`);
    this.name = 'SsrfBlockedError';
  }
}

const MAX_REDIRECTS = 5;

/**
 * Headers that may follow a redirect to another origin. Any other may be a
 * credential: API sources send whatever header their owner configured. The
 * webhook signature only proves who sent the body, which is sent along.
 */
const CROSS_ORIGIN_HEADERS = new Set([
  'accept',
  'accept-language',
  'content-language',
  'content-type',
  'user-agent',
  'x-feeder-signature',
  'x-feeder-timestamp',
]);

const BLOCKED_IPV4: [string, number][] = [
  ['0.0.0.0', 8], // "this" network / unspecified
  ['10.0.0.0', 8], // RFC1918
  ['100.64.0.0', 10], // CGNAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local (incl. cloud metadata 169.254.169.254)
  ['172.16.0.0', 12], // RFC1918
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.168.0.0', 16], // RFC1918
  ['198.18.0.0', 15], // benchmarking
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved
];

const BLOCKED_IPV6: [string, number][] = [
  ['::', 96], // unspecified, loopback and IPv4-compatible
  ['::ffff:0:0:0', 96], // IPv4-translated
  ['64:ff9b:1::', 48], // local-use NAT64
  ['2001::', 32], // Teredo
  ['2002::', 16], // 6to4
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['fec0::', 10], // site-local
  ['ff00::', 8], // multicast
];

const blockedAddresses = new BlockList();
for (const [base, bits] of BLOCKED_IPV4) {
  // Also matches the IPv4-mapped form (::ffff:a.b.c.d).
  blockedAddresses.addSubnet(base, bits, 'ipv4');
  // NAT64 leads to the embedded address, and public sites use it too.
  blockedAddresses.addSubnet(`64:ff9b::${base}`, 96 + bits, 'ipv6');
}
for (const [base, bits] of BLOCKED_IPV6) {
  blockedAddresses.addSubnet(base, bits, 'ipv6');
}

export function isBlockedIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 0) return true; // not a parseable IP -> treat as unsafe
  return blockedAddresses.check(
    ip.split('%')[0],
    version === 4 ? 'ipv4' : 'ipv6',
  );
}

function parseAllowedHosts(csv: string | undefined): Set<string> {
  return new Set(
    (csv ?? '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  );
}

/** Synchronous shape check used both by the DTO constraint and by the runtime guard. */
export function isSyntacticallySafeUrl(raw: string): boolean {
  if (isUrlTooLong(raw)) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost')) return false;
  if (isIP(host) && isBlockedIp(host)) return false;
  return true;
}

/**
 * Resolve the URL's host and throw `SsrfBlockedError` if it points at a
 * disallowed address. Returns the parsed URL on success.
 */
export async function assertUrlAllowed(
  raw: string,
  allowedHostsCsv?: string,
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SsrfBlockedError('not a valid URL');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SsrfBlockedError(`scheme "${url.protocol}" not allowed`);
  }

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const allowed = parseAllowedHosts(allowedHostsCsv);
  if (allowed.has(host)) return url;

  if (isIP(host)) {
    if (isBlockedIp(host))
      throw new SsrfBlockedError(
        `literal address ${host} is in a blocked range`,
      );
    return url;
  }

  if (host === 'localhost' || host.endsWith('.localhost')) {
    throw new SsrfBlockedError('localhost is not allowed');
  }

  let records: { address: string }[];
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new SsrfBlockedError(`DNS resolution failed for ${host}`);
  }
  if (records.length === 0)
    throw new SsrfBlockedError(`no DNS records for ${host}`);
  for (const { address } of records) {
    if (isBlockedIp(address)) {
      throw new SsrfBlockedError(
        `${host} resolves to blocked address ${address}`,
      );
    }
  }
  return url;
}

/**
 * Perform `fetch`, following redirects manually so every hop is re-checked by
 * `assertUrlAllowed`, and credentials stay with the origin they were meant for.
 * Caller owns timeouts via `init.signal`.
 */
export async function safeFetch(
  raw: string,
  init: RequestInit,
  allowedHostsCsv?: string,
): Promise<Response> {
  let currentUrl = (await assertUrlAllowed(raw, allowedHostsCsv)).toString();
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(currentUrl, { ...init, redirect: 'manual' });
    if (res.status >= 300 && res.status < 400 && res.headers.has('location')) {
      const next = new URL(res.headers.get('location') as string, currentUrl);
      const leavesOrigin = next.origin !== new URL(currentUrl).origin;
      currentUrl = (
        await assertUrlAllowed(next.toString(), allowedHostsCsv)
      ).toString();
      // Cache validators describe the URL they came from: another one could
      // answer 304 for content we never received.
      const headers = new Headers(init.headers);
      headers.delete('if-none-match');
      headers.delete('if-modified-since');
      for (const name of [...headers.keys()]) {
        if (leavesOrigin && !CROSS_ORIGIN_HEADERS.has(name)) {
          headers.delete(name);
        }
      }
      init = { ...init, headers };
      continue;
    }
    return res;
  }
  throw new SsrfBlockedError(`too many redirects (>${MAX_REDIRECTS})`);
}

@ValidatorConstraint({ name: 'isSafeUrl', async: false })
export class SafeUrlConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === 'string' && isSyntacticallySafeUrl(value);
  }
  defaultMessage(): string {
    return 'url must be a public http(s) URL (private/loopback/link-local addresses are rejected)';
  }
}

export function IsSafeUrl(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      target: object.constructor,
      propertyName,
      options: validationOptions,
      constraints: [],
      validator: SafeUrlConstraint,
    });
  };
}
