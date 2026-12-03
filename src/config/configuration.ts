import { z } from 'zod';

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');

const csv = z.string().transform((value) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean),
);

/**
 * Single source of truth for environment variables.
 * Validated once at boot: a missing required variable stops the app immediately.
 * Optional integration credentials stay optional so the API starts without them.
 */
export const envSchema = z
  .object({
    // App
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    API_PREFIX: z.string().default('api'),
    API_VERSION: z.string().default('1'),
    FRONTEND_URL: z.url().default('http://localhost:3001'),
    CORS_ORIGINS: csv.default(['http://localhost:3001', 'http://localhost:3000']),
    TRUST_PROXY: booleanString.default(false),
    SWAGGER_ENABLED: booleanString.default(true),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    BODY_SIZE_LIMIT: z.string().default('5mb'),

    // Rate limiting
    THROTTLE_TTL_MS: z.coerce.number().int().positive().default(60_000),
    THROTTLE_LIMIT: z.coerce.number().int().positive().default(120),

    // Database
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

    // Redis / queues
    REDIS_HOST: z.string().default('localhost'),
    REDIS_PORT: z.coerce.number().int().positive().default(6379),
    REDIS_PASSWORD: z.string().optional(),
    REDIS_DB: z.coerce.number().int().min(0).default(0),
    QUEUE_PREFIX: z.string().default('shikkhaai'),
    QUEUE_WORKERS_ENABLED: booleanString.default(true),

    // JWT
    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
    JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
    JWT_REFRESH_EXPIRES_IN: z.string().default('30d'),
    JWT_ISSUER: z.string().default('shikkhaai-api'),
    JWT_AUDIENCE: z.string().default('shikkhaai-clients'),
    /** Refresh-session lifetime when "remember me" is not ticked. */
    SESSION_TTL_HOURS: z.coerce.number().positive().default(12),

    // Demo mode (never in production): fixed OTP 123456, demo accounts accept any password
    // except "wrongpass", and the role switcher works — exactly what the frontend's demo UI expects.
    AUTH_DEMO_MODE: booleanString.default(false),
    SEED_DEMO_PASSWORD: z.string().min(8).default('demo-password-123'),
    // Load the bundled demo data (prisma/seed-data) at startup when the database is empty.
    SEED_ON_EMPTY: booleanString.default(true),
    // demo = every screen filled with sample users and activity; catalog = curriculum, boards,
    // books, plans and one super admin (SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD), for production.
    SEED_MODE: z.enum(['demo', 'catalog']).default('demo'),
    SEED_ADMIN_EMAIL: z.email().default('super@shikkha.ai'),
    SEED_ADMIN_PASSWORD: z.string().min(8).optional(),
    OTP_TTL_MINUTES: z.coerce.number().int().positive().default(10),
    OTP_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
    // required: sign-up/sign-in codes must be emailed; optional: go ahead when no mail could be sent.
    AUTH_EMAIL_VERIFICATION: z.enum(['required', 'optional']).default('required'),

    // File storage
    STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
    STORAGE_LOCAL_PATH: z.string().default('./storage'),
    STORAGE_ENDPOINT: z.string().optional(),
    STORAGE_REGION: z.string().default('ap-southeast-1'),
    STORAGE_BUCKET: z.string().default('shikkhaai-dev'),
    STORAGE_ACCESS_KEY: z.string().optional(),
    STORAGE_SECRET_KEY: z.string().optional(),
    UPLOAD_MAX_FILE_SIZE_MB: z.coerce.number().positive().default(25),

    // Integrations (all optional; "none"/"console" keeps them disabled)
    // service = the ShikkhaAI AI service (education-ai) at AI_SERVICE_URL. No AI runs here:
    // with "none" every AI feature answers 503 AI_NOT_CONFIGURED.
    AI_PROVIDER: z.enum(['none', 'service']).default('none'),
    AI_SERVICE_URL: z.url().default('http://localhost:8100'),
    AI_SERVICE_KEY: z.string().optional(),
    AI_SERVICE_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),
    EMAIL_PROVIDER: z.enum(['console', 'resend', 'smtp', 'none']).default('console'),
    PUSH_PROVIDER: z.enum(['none', 'fcm']).default('none'),
    /** Firebase service account: a JSON file path, the JSON itself, or base64 JSON. */
    FCM_SERVICE_ACCOUNT: z.string().optional(),
    RESEND_API_KEY: z.string().optional(),
    // EMAIL_PROVIDER=smtp (e.g. Gmail: smtp.gmail.com, port 465, an app password). SMTP_SECURE defaults to port 465.
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_SECURE: booleanString.optional(),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    EMAIL_FROM: z.string().default('ShikkhaAI <no-reply@shikkha.ai>'),
    SMS_PROVIDER: z.enum(['console', 'none']).default('console'),
    // manual = bKash/Nagad/Rocket/Upay send-money with an admin-verified transaction id.
    PAYMENT_PROVIDER: z.enum(['none', 'mock', 'manual']).default('manual'),
  })
  .superRefine((env, ctx) => {
    if (env.PUSH_PROVIDER === 'fcm' && !env.FCM_SERVICE_ACCOUNT) {
      ctx.addIssue({
        code: 'custom',
        path: ['FCM_SERVICE_ACCOUNT'],
        message: 'FCM_SERVICE_ACCOUNT is required when PUSH_PROVIDER=fcm',
      });
    }
    if (env.EMAIL_PROVIDER === 'resend' && !env.RESEND_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['RESEND_API_KEY'],
        message: 'RESEND_API_KEY is required when EMAIL_PROVIDER=resend',
      });
    }
    if (env.EMAIL_PROVIDER === 'smtp' && (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS)) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_HOST'],
        message: 'SMTP_HOST, SMTP_USER and SMTP_PASS are required when EMAIL_PROVIDER=smtp',
      });
    }
    if (env.AI_PROVIDER === 'service' && (!env.AI_SERVICE_KEY || env.AI_SERVICE_KEY.length < 32)) {
      ctx.addIssue({
        code: 'custom',
        path: ['AI_SERVICE_KEY'],
        message: 'AI_SERVICE_KEY (32+ chars) is required when AI_PROVIDER=service',
      });
    }
    if (env.NODE_ENV === 'production' && env.SEED_ON_EMPTY && env.SEED_MODE === 'demo') {
      ctx.addIssue({
        code: 'custom',
        path: ['SEED_MODE'],
        message:
          'Production must not load demo data: set SEED_MODE=catalog (or SEED_ON_EMPTY=false)',
      });
    }
    if (
      env.NODE_ENV === 'production' &&
      env.SEED_ON_EMPTY &&
      env.SEED_MODE === 'catalog' &&
      (!env.SEED_ADMIN_PASSWORD || env.SEED_ADMIN_PASSWORD.length < 12)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['SEED_ADMIN_PASSWORD'],
        message: 'Set a private SEED_ADMIN_PASSWORD (12+ chars) for the first super admin',
      });
    }
    if (env.NODE_ENV === 'production' && env.AUTH_DEMO_MODE) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_DEMO_MODE'],
        message: 'AUTH_DEMO_MODE must be false in production',
      });
    }
    // In production a console "provider" never delivers sign-in codes.
    if (env.NODE_ENV === 'production' && env.EMAIL_PROVIDER === 'console') {
      ctx.addIssue({
        code: 'custom',
        path: ['EMAIL_PROVIDER'],
        message:
          'EMAIL_PROVIDER=console is not allowed in production (emails and OTP codes would never be delivered)',
      });
    }
    if (env.NODE_ENV === 'production' && env.PAYMENT_PROVIDER === 'mock') {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_PROVIDER'],
        message: 'PAYMENT_PROVIDER=mock is not allowed in production',
      });
    }
    if (env.NODE_ENV === 'production' && env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_REFRESH_SECRET'],
        message: 'Access and refresh secrets must differ in production',
      });
    }
    if (env.STORAGE_PROVIDER === 's3' && (!env.STORAGE_ACCESS_KEY || !env.STORAGE_SECRET_KEY)) {
      ctx.addIssue({
        code: 'custom',
        path: ['STORAGE_ACCESS_KEY'],
        message: 'STORAGE_ACCESS_KEY and STORAGE_SECRET_KEY are required when STORAGE_PROVIDER=s3',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;
