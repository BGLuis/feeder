/**
 * Build a privacy-preserving first-party favicon URL via Feeder's backend proxy
 * (`/api/feeds/favicon?url=...`), avoiding third-party requests (e.g. Google s2/favicons).
 */
export function buildSourceFaviconUrl(
  rawUrl: string | null | undefined,
  apiBaseUrl: string | null | undefined = '/api',
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname) return null;
    const base = (apiBaseUrl || '/api').replace(/\/+$/, '');
    return `${base}/feeds/favicon?url=${encodeURIComponent(parsed.origin)}`;
  } catch {
    return null;
  }
}
