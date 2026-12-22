import { Router } from 'express';
import { z } from 'zod';
import { runJobBatch } from '../jobRunner.js';
import { Job } from '../models/job.model.js';
import { env } from '../../config/env.js';
import { signJobRequest, timingSafeEqualStr } from '../../utils/tokens.js';
import { asyncHandler, Errors, sendSuccess } from '../../utils/errors.js';
import { jobRunnerLimiter } from '../../middleware/rateLimits.js';
import { requireAuth } from '../../middleware/auth.js';
import { requireOrgAccess, requireOrgRoles } from '../../middleware/tenant.js';

const MAX_TIMESTAMP_DRIFT_MS = 5 * 60 * 1000; // 5 minutes replay protection

const runJobsBodySchema = z
  .object({
    batchSize: z.number().int().min(1).max(100).optional().default(25),
  })
  .strict();

function verifySchedulerAuth(req, _res, next) {
  const secretHeader = req.get('x-job-secret');
  const timestampHeader = req.get('x-job-timestamp');
  const signatureHeader = req.get('x-job-signature');

  // Option 1: HMAC-signed timestamp (recommended for GitHub Actions / external cron)
  if (timestampHeader && signatureHeader) {
    const ts = Number(timestampHeader);
    if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > MAX_TIMESTAMP_DRIFT_MS) {
      return next(Errors.unauthorized('Scheduler timestamp expired or invalid', 'JOB_TIMESTAMP_INVALID'));
    }
    const rawBody = JSON.stringify(req.body || {});
    const expected = signJobRequest(timestampHeader, rawBody);
    if (!timingSafeEqualStr(signatureHeader, expected)) {
      return next(Errors.unauthorized('Invalid scheduler HMAC signature', 'JOB_SIGNATURE_INVALID'));
    }
    return next();
  }

  // Option 2: Direct constant-time secret header (compatible with simple HTTPS schedulers)
  if (secretHeader && timingSafeEqualStr(secretHeader, env.JOB_SECRET)) {
    return next();
  }

  return next(Errors.unauthorized('Invalid or missing scheduler credentials', 'JOB_UNAUTHORIZED'));
}

export const internalJobsRouter = Router();
export const orgJobsRouter = Router({ mergeParams: true });

internalJobsRouter.post(
  '/run',
  jobRunnerLimiter,
  verifySchedulerAuth,
  asyncHandler(async (req, res) => {
    const parsed = runJobsBodySchema.safeParse(req.body || {});
    const batchSize = parsed.success ? parsed.data.batchSize : 25;
    const stats = await runJobBatch({ batchSize });
    return sendSuccess(res, stats, 200);
  })
);

// Owner/admin visibility into durable job queue & failed deliveries for their organization
orgJobsRouter.use(requireAuth, requireOrgAccess, requireOrgRoles('owner', 'admin'));
orgJobsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const [summary, recentFailed] = await Promise.all([
      Job.aggregate([
        { $match: { orgId: req.org._id } },
        { $group: { _id: '$state', count: { $sum: 1 } } },
      ]),
      Job.find({ orgId: req.org._id, state: 'failed' })
        .sort({ updatedAt: -1 })
        .limit(20)
        .select('type eventKey attempts maxAttempts lastError runAt updatedAt')
        .lean(),
    ]);

    const counts = { pending: 0, leased: 0, sent: 0, failed: 0, cancelled: 0 };
    for (const s of summary) {
      counts[s._id] = s.count;
    }

    return sendSuccess(res, { counts, recentFailed });
  })
);
