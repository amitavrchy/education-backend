import { registerAs } from '@nestjs/config';
import { envSchema } from './configuration.js';

export const storageConfig = registerAs('storage', () => {
  const env = envSchema.parse(process.env);
  return {
    provider: env.STORAGE_PROVIDER,
    localPath: env.STORAGE_LOCAL_PATH,
    endpoint: env.STORAGE_ENDPOINT,
    region: env.STORAGE_REGION,
    bucket: env.STORAGE_BUCKET,
    accessKey: env.STORAGE_ACCESS_KEY,
    secretKey: env.STORAGE_SECRET_KEY,
  };
});

export const integrationsConfig = registerAs('integrations', () => {
  const env = envSchema.parse(process.env);
  return {
    ai: {
      provider: env.AI_PROVIDER,
      serviceUrl: env.AI_SERVICE_URL,
      serviceKey: env.AI_SERVICE_KEY,
      serviceTimeoutMs: env.AI_SERVICE_TIMEOUT_MS,
    },
    email: {
      provider: env.EMAIL_PROVIDER,
      from: env.EMAIL_FROM,
      resendApiKey: env.RESEND_API_KEY,
      smtp: {
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE ?? env.SMTP_PORT === 465,
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    },
    push: { provider: env.PUSH_PROVIDER, serviceAccount: env.FCM_SERVICE_ACCOUNT },
    sms: { provider: env.SMS_PROVIDER },
    payment: { provider: env.PAYMENT_PROVIDER },
    auth: {
      demoMode: env.AUTH_DEMO_MODE && env.NODE_ENV !== 'production',
      seedDemoPassword: env.SEED_DEMO_PASSWORD,
      otpTtlMinutes: env.OTP_TTL_MINUTES,
      otpMaxAttempts: env.OTP_MAX_ATTEMPTS,
      emailVerification: env.AUTH_EMAIL_VERIFICATION,
    },
  };
});

export type StorageConfig = ReturnType<typeof storageConfig>;
export type IntegrationsConfig = ReturnType<typeof integrationsConfig>;
