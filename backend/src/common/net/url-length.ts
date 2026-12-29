/**
 * `new URL` converts a host to ASCII in quadratic time: 44 ms for 4,000 letters,
 * 2 ms for 1,000. Signed image addresses are long, but plain ASCII.
 */
export function isUrlTooLong(raw: string): boolean {
  // eslint-disable-next-line no-control-regex
  return raw.length > (/[^\x00-\x7f]/.test(raw) ? 1_024 : 4_096);
}
