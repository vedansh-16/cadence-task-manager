import { z } from 'zod';
import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

const isProd = process.env.NODE_ENV === 'production';

// Generate ephemeral dev secrets ONLY in non-production when omitted so local boot works safely
function devFallback(name, length = 48) {
  if (isProd) return undefined;
  return crypto.createHash('sha256').update(`cadence-dev-${name}`).digest('hex').slice(0, length);
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  MONGODB_URI: z.string().optional(),
  ALLOW_IN_MEMORY_DB: z
    .string()
    .optional()
    .transform((v) => v === 'true'),

  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_ISSUER: z.string().min(1).default('cadence-api'),
  JWT_AUDIENCE: z.string().min(1).default('cadence-web'),
  JWT_ACCESS_EXPIRES: z.string().default('15m'),
  REFRESH_TOKEN_DAYS: z.coerce.number().int().min(1).max(90).default(7),

  DOWNLOAD_TOKEN_SECRET: z.string().min(32, 'DOWNLOAD_TOKEN_SECRET must be at least 32 characters'),
  JOB_SECRET: z.string().min(32, 'JOB_SECRET must be at least 32 characters'),

  APP_ORIGIN: z.string().url().default('http://localhost:5173'),
  API_ORIGIN: z.string().url().default('http://localhost:5000'),
  ADDITIONAL_ALLOWED_ORIGINS: z.string().optional().default(''),
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),

  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(''),
  GOOGLE_CALLBACK_URL: z
    .string()
    .optional()
    .default('http://localhost:5000/api/v1/auth/google/callback'),

  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  EMAIL_FROM: z.string().optional().default('Cadence <noreply@cadence.local>'),
  EMAIL_PROVIDER: z.enum(['smtp', 'resend', 'log']).default('smtp'),
  EMAIL_API_KEY: z.string().optional().default(''),

  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  LOCAL_STORAGE_DIR: z.string().default('./storage/private'),
  STORAGE_URL: z.string().optional().default(''),
  STORAGE_KEY: z.string().optional().default(''),
  STORAGE_SECRET: z.string().optional().default(''),
  STORAGE_BUCKET: z.string().optional().default(''),
  STORAGE_REGION: z.string().optional().default('auto'),

  ALLOW_DEMO_SEED: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
});

export function loadEnv(overrides = {}) {
  const raw = {
    ...process.env,
    JWT_SECRET: process.env.JWT_SECRET || devFallback('jwt-secret', 64),
    DOWNLOAD_TOKEN_SECRET: process.env.DOWNLOAD_TOKEN_SECRET || devFallback('download-secret', 64),
    JOB_SECRET: process.env.JOB_SECRET || devFallback('job-secret', 64),
    ...overrides,
  };

  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const formatted = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }

  const env = parsed.data;
  if (env.NODE_ENV === 'production') {
    if (!env.MONGODB_URI) {
      throw new Error('MONGODB_URI is required in production');
    }
    if (env.ALLOW_IN_MEMORY_DB) {
      throw new Error('ALLOW_IN_MEMORY_DB must never be enabled in production');
    }
  }

  const extraOrigins = env.ADDITIONAL_ALLOWED_ORIGINS
    ? env.ADDITIONAL_ALLOWED_ORIGINS.split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  return {
    ...env,
    IS_PROD: env.NODE_ENV === 'production',
    IS_TEST: env.NODE_ENV === 'test',
    ALLOWED_ORIGINS: Array.from(new Set([env.APP_ORIGIN, ...extraOrigins])),
    GOOGLE_ENABLED: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    SMTP_ENABLED: Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS),
    RESEND_ENABLED: Boolean(env.EMAIL_PROVIDER === 'resend' && env.EMAIL_API_KEY),
    COOKIE_SECURE: env.NODE_ENV === 'production' || env.COOKIE_SAMESITE === 'none',
  };
}

export const env = loadEnv();
