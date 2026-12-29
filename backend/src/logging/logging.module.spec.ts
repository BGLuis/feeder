import { redactBody } from './logging.module';

describe('request log redaction', () => {
  it('hides every credential the account routes receive', () => {
    expect(
      redactBody({ current: 'old-password', next: 'new-password' }),
    ).toEqual({ current: '[Redacted]', next: '[Redacted]' });
    expect(
      redactBody({ password: 'a-password', clientResponse: { id: 'x' } }),
    ).toEqual({ password: '[Redacted]', clientResponse: '[Redacted]' });
  });

  it('keeps ordinary fields readable', () => {
    expect(redactBody({ name: 'Ada' })).toEqual({ name: 'Ada' });
  });
});
