import { envSchema } from '../../src/config/configuration.js';

/** The production server's env (EC2): Gmail SMTP, email-only codes, no seeding (the database is live), no SMS settings. */
const production = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://u:p@postgres:5432/shikkhaai',
  JWT_ACCESS_SECRET: 'a'.repeat(64),
  JWT_REFRESH_SECRET: 'b'.repeat(64),
  AI_PROVIDER: 'service',
  AI_SERVICE_KEY: 'k'.repeat(40),
  EMAIL_PROVIDER: 'smtp',
  SMTP_HOST: 'smtp.gmail.com',
  SMTP_PORT: '465',
  SMTP_USER: 'sender@example.com',
  SMTP_PASS: 'app-password',
  AUTH_EMAIL_VERIFICATION: 'required',
  SEED_ON_EMPTY: 'false',
};

describe('env schema', () => {
  it('accepts the SMTP production setup without SMS settings', () => {
    const result = envSchema.safeParse(production);
    expect(result.error?.issues ?? []).toEqual([]);
    expect(result.data?.SMTP_PORT).toBe(465);
    expect(result.data?.AUTH_EMAIL_VERIFICATION).toBe('required');
  });

  it('requires host, user and password for EMAIL_PROVIDER=smtp', () => {
    const result = envSchema.safeParse({ ...production, SMTP_HOST: undefined, SMTP_PASS: undefined });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path.join('.'))).toContain('SMTP_HOST');
  });

  it('only allows required or optional email verification', () => {
    expect(envSchema.safeParse({ ...production, AUTH_EMAIL_VERIFICATION: 'off' }).success).toBe(false);
    expect(envSchema.safeParse({ ...production, AUTH_EMAIL_VERIFICATION: 'optional' }).success).toBe(true);
  });
});
