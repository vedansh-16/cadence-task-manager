import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

function createLimiter({ windowMs, max, keyGenerator, message }) {
  return rateLimit({
    windowMs,
    max: env.IS_TEST ? 10000 : max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator,
    handler: (req, res) => {
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: message || 'Too many requests. Please try again later.',
          details: null,
          requestId: req.id || null,
        },
      });
    },
  });
}

export const generalLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  max: 600,
  message: 'Rate limit exceeded. Please slow down.',
});

export const authLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  keyGenerator: (req) => `${req.ip}:${(req.body?.email || '').toLowerCase()}`,
  message: 'Too many authentication attempts. Please try again in 15 minutes.',
});

export const passwordResetLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => `${req.ip}:${(req.body?.email || '').toLowerCase()}`,
  message: 'Too many verification or password reset requests.',
});

export const inviteLimiter = createLimiter({
  windowMs: 60 * 60 * 1000,
  max: 50,
  message: 'Invitation rate limit reached.',
});

export const uploadLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  max: 40,
  message: 'Upload rate limit reached. Please wait before uploading more files.',
});

export const jobRunnerLimiter = createLimiter({
  windowMs: 60 * 1000,
  max: 10,
  message: 'Job runner rate limit reached.',
});
