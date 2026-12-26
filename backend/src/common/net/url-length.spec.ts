import { isUrlTooLong } from './url-length';

describe('isUrlTooLong', () => {
  it.each([
    [
      'a signed image address',
      `https://a.example/?${'s'.repeat(4_000)}`,
      false,
    ],
    ['a longer one', `https://a.example/?${'s'.repeat(4_100)}`, true],
    ['an accent in a short address', 'https://a.example/ação', false],
    ['many letters outside ASCII', `https://${'文'.repeat(1_100)}/`, true],
  ])('%s', (_name, url, tooLong) => {
    expect(isUrlTooLong(url)).toBe(tooLong);
  });
});
