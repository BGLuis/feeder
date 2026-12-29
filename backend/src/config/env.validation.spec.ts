import { envValidationSchema } from './env.validation';

describe('envValidationSchema', () => {
  const validate = (retention?: string) =>
    envValidationSchema.validate({
      DB_USER: 'user',
      DB_PASSWORD: 'password',
      DB_NAME: 'feeder',
      JWT_SECRET: 'x'.repeat(32),
      ENCRYPTION_KEY: '0'.repeat(64),
      ARTICLE_RETENTION_DAYS: retention,
    });

  it.each([
    [undefined, 90],
    ['0', 0],
    ['30', 30],
  ])('ARTICLE_RETENTION_DAYS=%s gives %s days', (input, expected) => {
    const { error, value } = validate(input);

    expect(error).toBeUndefined();
    expect(value.ARTICLE_RETENTION_DAYS).toBe(expected);
  });

  it.each(['-1', 'ninety', '1.5', '', '999999999'])(
    'refuses to boot with ARTICLE_RETENTION_DAYS=%j',
    (input) => {
      expect(validate(input).error?.message).toContain(
        'ARTICLE_RETENTION_DAYS',
      );
    },
  );
});
