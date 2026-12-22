import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import crypto from 'node:crypto';
import swaggerUi from 'swagger-ui-express';
import mongoose from 'mongoose';

import { env } from './config/env.js';
import { logger } from './utils/logger.js';
import { generalLimiter } from './middleware/rateLimits.js';
import { rejectUnsafeKeysMiddleware } from './middleware/validate.js';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';

import { authRouter, userRouter } from './modules/auth/routes/auth.routes.js';
import { orgRouter, inviteRouter } from './modules/organizations/routes/organization.routes.js';
import { projectRouter } from './modules/projects/routes/project.routes.js';
import { taskRouter, boardRouter, myTasksRouter } from './modules/tasks/routes/task.routes.js';
import { commentRouter } from './modules/comments/routes/comment.routes.js';
import {
  attachmentRouter,
  attachmentDownloadRouter,
} from './modules/attachments/routes/attachment.routes.js';
import {
  notificationRouter,
  projectActivityRouter,
  orgActivityRouter,
} from './modules/notifications/routes/notification.routes.js';
import {
  orgAnalyticsRouter,
  projectAnalyticsRouter,
} from './modules/analytics/routes/analytics.routes.js';
import { internalJobsRouter, orgJobsRouter } from './jobs/routes/job.routes.js';
import { openApiSpec } from './docs/openapi.js';

export function createApp() {
  const app = express();

  if (env.TRUST_PROXY > 0) {
    app.set('trust proxy', env.TRUST_PROXY);
  }

  app.disable('x-powered-by');

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"], // Swagger UI compatibility
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'https:'],
          connectSrc: ["'self'", ...env.ALLOWED_ORIGINS],
        },
      },
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        // Allow server-to-server / curl / same-origin requests with no Origin header
        if (!origin) return callback(null, true);
        if (env.ALLOWED_ORIGINS.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} is not allowed by CORS`));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Request-Id'],
    })
  );

  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.get('x-request-id') || crypto.randomUUID(),
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    })
  );

  app.use((req, res, next) => {
    if (req.id) res.setHeader('X-Request-Id', String(req.id));
    next();
  });

  app.use(cookieParser());
  app.use(express.json({ limit: '512kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(rejectUnsafeKeysMiddleware);

  // Health & OpenAPI documentation
  app.get('/api/v1/health', (_req, res) => {
    const dbReady = mongoose.connection.readyState === 1;
    res.status(dbReady ? 200 : 503).json({
      data: {
        status: dbReady ? 'ok' : 'degraded',
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
        capabilities: {
          googleOAuth: env.GOOGLE_ENABLED,
          emailProvider: env.RESEND_ENABLED ? 'resend' : env.SMTP_ENABLED ? 'smtp' : 'dev-log',
          storageProvider: env.STORAGE_PROVIDER,
        },
      },
    });
  });

  app.get('/api/openapi.json', (_req, res) => {
    res.json(openApiSpec);
  });
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  // Rate limit general API calls
  app.use('/api/v1', generalLimiter);

  // Auth & Profile
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/users', userRouter);

  // Workspaces & Invitations
  app.use('/api/v1/organizations', orgRouter);
  app.use('/api/v1/invitations', inviteRouter);

  // Workspace-scoped resources
  app.use('/api/v1/organizations/:orgId/my-tasks', myTasksRouter);
  app.use('/api/v1/organizations/:orgId/notifications', notificationRouter);
  app.use('/api/v1/organizations/:orgId/activity', orgActivityRouter);
  app.use('/api/v1/organizations/:orgId/analytics', orgAnalyticsRouter);
  app.use('/api/v1/organizations/:orgId/jobs', orgJobsRouter);

  // Projects & Project-scoped resources
  app.use('/api/v1/organizations/:orgId/projects', projectRouter);
  app.use('/api/v1/organizations/:orgId/projects/:projectId/board', boardRouter);
  app.use('/api/v1/organizations/:orgId/projects/:projectId/activity', projectActivityRouter);
  app.use('/api/v1/organizations/:orgId/projects/:projectId/analytics', projectAnalyticsRouter);

  // Tasks, Comments, Attachments
  app.use('/api/v1/organizations/:orgId/projects/:projectId/tasks', taskRouter);
  app.use(
    '/api/v1/organizations/:orgId/projects/:projectId/tasks/:taskId/comments',
    commentRouter
  );
  app.use(
    '/api/v1/organizations/:orgId/projects/:projectId/tasks/:taskId/attachments',
    attachmentRouter
  );

  // Short-lived signed private attachment downloads
  app.use('/api/v1/attachments', attachmentDownloadRouter);

  // Internal authenticated scheduler endpoint
  app.use('/api/v1/internal/jobs', internalJobsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
