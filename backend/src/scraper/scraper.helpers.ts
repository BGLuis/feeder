import { createHash } from 'node:crypto';
import { decryptSecret, isEncrypted } from '../common/crypto/secret-box';

export type DeliveryMode = 'INDIVIDUAL' | 'DIGEST' | 'NOTICE';

export interface ApiConfig {
  method?: 'GET' | 'POST';
  headers?: Record<string, string> | string;
  body?: unknown;
  itemsPath?: string;
  idPath?: string;
  titlePath?: string;
  urlPath?: string;
  urlTemplate?: string;
  contentPath?: string;
  imagePath?: string;
  datePath?: string;
}

export function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

/**
 * Split a CSS selector with an optional trailing `@attr` extractor
 * (e.g. `h2 a@href`, `img@src`, `time@datetime`, or `@href`).
 * Ignores `@` inside attribute brackets `[...]`.
 */
export function parseSelectorWithAttr(raw: string): {
  selector: string;
  attr: string | null;
} {
  const trimmed = raw.trim();
  let bracketDepth = 0;
  let lastAt = -1;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '[') bracketDepth++;
    else if (ch === ']' && bracketDepth > 0) bracketDepth--;
    else if (ch === '@' && bracketDepth === 0) lastAt = i;
  }

  if (lastAt !== -1) {
    const attrCandidate = trimmed.slice(lastAt + 1).trim();
    if (/^[a-zA-Z0-9_-]+$/.test(attrCandidate)) {
      return {
        selector: trimmed.slice(0, lastAt).trim(),
        attr: attrCandidate,
      };
    }
  }
  return { selector: trimmed, attr: null };
}

/**
 * Read a nested value by dot-path (supports `a.b.c` and `items[0].url` / `items.0.url`).
 */
export function getByDotPath(obj: unknown, path?: string | null): unknown {
  if (obj === null || obj === undefined) return undefined;
  const clean = path?.trim();
  if (!clean || clean === '$') return obj;

  const segments = clean
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean);

  let current: any = obj;
  for (const seg of segments) {
    if (current === null || current === undefined) return undefined;
    current = current[seg];
  }
  return current;
}

export function toScalarString(value: unknown): string {
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return String(value);
  }
  return '';
}

export function resolveApiHeaders(
  rawHeaders: Record<string, string> | string | undefined,
): Record<string, string> {
  if (!rawHeaders) return {};

  let parsed: unknown = rawHeaders;
  if (typeof rawHeaders === 'string') {
    const decrypted = decryptSecret(rawHeaders);
    try {
      parsed = JSON.parse(decrypted);
    } catch {
      return {};
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {};
  }

  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
    const str = toScalarString(v);
    if (!str) continue;
    out[k] = isEncrypted(str) ? decryptSecret(str) : str;
  }
  return out;
}

export function interpolateUrlTemplate(
  template: string,
  item: any,
  idPath?: string,
): string {
  return template.replace(/\{\{([^}]+)\}\}/g, (_m, rawKey: string) => {
    const key = rawKey.trim();
    let val: unknown;
    if (key === 'id' && idPath) {
      val = getByDotPath(item, idPath);
    } else {
      val = getByDotPath(item, key);
    }
    const str = toScalarString(val);
    return str ? encodeURIComponent(str) : '';
  });
}

export function parseDateValue(raw: unknown): Date | null {
  if (!raw) return null;
  if (raw instanceof Date) {
    return Number.isFinite(raw.getTime()) ? raw : null;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw < 1e12 ? raw * 1000 : raw;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) ? d : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/^\d{10,13}$/.test(trimmed)) {
      const n = Number(trimmed);
      const ms = trimmed.length === 10 ? n * 1000 : n;
      const d = new Date(ms);
      return Number.isFinite(d.getTime()) ? d : null;
    }
    const d = new Date(trimmed);
    return Number.isFinite(d.getTime()) ? d : null;
  }
  return null;
}

/**
 * Some feeds list the oldest item first, so a cap on the raw order would never
 * reach the new ones. Items without a date count as new, like when stored.
 */
export function newestFirst<T extends { pubDate?: string }>(items: T[]): T[] {
  const time = (item: T) => parseDateValue(item.pubDate)?.getTime() ?? Infinity;
  return items
    .map((item) => ({ item, time: time(item) }))
    .sort((a, b) => (a.time === b.time ? 0 : b.time - a.time))
    .map(({ item }) => item);
}

export function customFeedMatchesSubscription(
  customFeed: {
    subscriptionIds?: string[] | null;
    tags?: string[] | null;
    matchMode?: 'ANY' | 'ALL';
  },
  sub: { id?: string; tags?: string[] | null },
): boolean {
  const subIds = customFeed.subscriptionIds ?? [];
  const feedTags = customFeed.tags ?? [];
  if (subIds.length === 0 && feedTags.length === 0) return false;

  const matchesSub = Boolean(sub.id && subIds.includes(sub.id));
  const matchesTag =
    feedTags.length > 0 && (sub.tags ?? []).some((t) => feedTags.includes(t));

  if (customFeed.matchMode === 'ALL') {
    return (
      (subIds.length === 0 || matchesSub) &&
      (feedTags.length === 0 || matchesTag)
    );
  }
  return matchesSub || matchesTag;
}
