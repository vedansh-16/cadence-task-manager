import { Router } from 'express';
import { z } from 'zod';
import { Notification } from '../models/notification.model.js';
import { ActivityLog } from '../models/activityLog.model.js';
import { User } from '../../auth/models/user.model.js';
import { Project } from '../../projects/models/project.model.js';
import { requireAuth } from '../../../middleware/auth.js';
import {
  requireOrgAccess,
  requireOrgRoles,
  requireProjectAccess,
} from '../../../middleware/tenant.js';
import { validate } from '../../../middleware/validate.js';
import { asyncHandler, Errors, sendSuccess } from '../../../utils/errors.js';
import { decodeCursor, encodeCursor, isValidObjectId, toObjectId } from '../../../utils/helpers.js';

const notifQuerySchema = z
  .object({
    unread: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === 'true')),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).optional().default(30),
  })
  .strict();

const markReadSchema = z
  .object({
    read: z.boolean(),
  })
  .strict();

const activityQuerySchema = z
  .object({
    taskId: z.string().optional(),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).optional().default(30),
  })
  .strict();

export const notificationRouter = Router({ mergeParams: true });
export const projectActivityRouter = Router({ mergeParams: true });
export const orgActivityRouter = Router({ mergeParams: true });

// Mounted at /organizations/:orgId/notifications
notificationRouter.use(requireAuth, requireOrgAccess);

notificationRouter.get(
  '/',
  validate({ query: notifQuerySchema }),
  asyncHandler(async (req, res) => {
    const { unread, cursor, limit } = req.query;
    const filter = { orgId: req.org._id, userId: req.user._id };
    if (unread === true) filter.readAt = null;
    if (cursor) {
      const parsed = decodeCursor(cursor);
      if (parsed?.id) filter._id = { $lt: toObjectId(parsed.id, 'cursor') };
    }

    const [docs, unreadCount] = await Promise.all([
      Notification.find(filter)
        .sort({ _id: -1 })
        .limit(limit + 1)
        .lean(),
      Notification.countDocuments({ orgId: req.org._id, userId: req.user._id, readAt: null }),
    ]);

    const hasMore = docs.length > limit;
    const page = hasMore ? docs.slice(0, limit) : docs;

    const data = page.map((n) => ({
      id: String(n._id),
      orgId: String(n.orgId),
      projectId: n.projectId ? String(n.projectId) : null,
      taskId: n.taskId ? String(n.taskId) : null,
      type: n.type,
      message: n.message,
      read: Boolean(n.readAt),
      readAt: n.readAt,
      createdAt: n.createdAt,
    }));

    const nextCursor = hasMore ? encodeCursor({ id: String(page[page.length - 1]._id) }) : null;
    return sendSuccess(res, data, 200, { nextCursor, unreadCount });
  })
);

notificationRouter.patch(
  '/:id',
  validate({ body: markReadSchema }),
  asyncHandler(async (req, res) => {
    const notification = await Notification.findOneAndUpdate(
      {
        _id: toObjectId(req.params.id, 'notification ID'),
        orgId: req.org._id,
        userId: req.user._id,
      },
      { $set: { readAt: req.body.read ? new Date() : null } },
      { new: true }
    ).lean();

    if (!notification) throw Errors.notFound('Notification not found');
    return sendSuccess(res, {
      id: String(notification._id),
      read: Boolean(notification.readAt),
      readAt: notification.readAt,
    });
  })
);

notificationRouter.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    const result = await Notification.updateMany(
      { orgId: req.org._id, userId: req.user._id, readAt: null },
      { $set: { readAt: new Date() } }
    );
    return sendSuccess(res, { updatedCount: result.modifiedCount || 0 });
  })
);

async function hydrateActivity(docs) {
  const actorIds = Array.from(new Set(docs.map((d) => d.actorId).filter(Boolean).map(String)));
  const projectIds = Array.from(new Set(docs.map((d) => d.projectId).filter(Boolean).map(String)));

  const [actors, projects] = await Promise.all([
    User.find({ _id: { $in: actorIds } })
      .select('name email avatar')
      .lean(),
    Project.find({ _id: { $in: projectIds } })
      .select('name')
      .lean(),
  ]);

  const actorMap = new Map(actors.map((a) => [String(a._id), a]));
  const projectMap = new Map(projects.map((p) => [String(p._id), p]));

  return docs.map((d) => {
    const actor = d.actorId ? actorMap.get(String(d.actorId)) : null;
    const project = d.projectId ? projectMap.get(String(d.projectId)) : null;
    return {
      id: String(d._id),
      action: d.action,
      entityId: String(d.entityId),
      projectId: d.projectId ? String(d.projectId) : null,
      projectName: project?.name || null,
      taskId: d.taskId ? String(d.taskId) : null,
      actor: actor
        ? { id: String(actor._id), name: actor.name, avatar: actor.avatar || null }
        : { id: null, name: 'System', avatar: null },
      changes: d.changes || null,
      createdAt: d.createdAt,
    };
  });
}

// Mounted at /organizations/:orgId/projects/:projectId/activity
projectActivityRouter.use(requireAuth, requireOrgAccess, requireProjectAccess);
projectActivityRouter.get(
  '/',
  validate({ query: activityQuerySchema }),
  asyncHandler(async (req, res) => {
    const { taskId, cursor, limit } = req.query;
    const filter = { orgId: req.org._id, projectId: req.project._id };
    if (taskId) {
      if (!isValidObjectId(taskId)) throw Errors.badRequest('Invalid taskId');
      filter.taskId = toObjectId(taskId);
    }
    if (cursor) {
      const parsed = decodeCursor(cursor);
      if (parsed?.id) filter._id = { $lt: toObjectId(parsed.id, 'cursor') };
    }

    const docs = await ActivityLog.find(filter)
      .sort({ _id: -1 })
      .limit(limit + 1)
      .lean();
    const hasMore = docs.length > limit;
    const page = hasMore ? docs.slice(0, limit) : docs;
    const nextCursor = hasMore ? encodeCursor({ id: String(page[page.length - 1]._id) }) : null;

    return sendSuccess(res, await hydrateActivity(page), 200, { nextCursor });
  })
);

// Mounted at /organizations/:orgId/activity (owner/admin only)
orgActivityRouter.use(requireAuth, requireOrgAccess, requireOrgRoles('owner', 'admin'));
orgActivityRouter.get(
  '/',
  validate({ query: activityQuerySchema }),
  asyncHandler(async (req, res) => {
    const { cursor, limit } = req.query;
    const filter = { orgId: req.org._id };
    if (cursor) {
      const parsed = decodeCursor(cursor);
      if (parsed?.id) filter._id = { $lt: toObjectId(parsed.id, 'cursor') };
    }

    const docs = await ActivityLog.find(filter)
      .sort({ _id: -1 })
      .limit(limit + 1)
      .lean();
    const hasMore = docs.length > limit;
    const page = hasMore ? docs.slice(0, limit) : docs;
    const nextCursor = hasMore ? encodeCursor({ id: String(page[page.length - 1]._id) }) : null;

    return sendSuccess(res, await hydrateActivity(page), 200, { nextCursor });
  })
);
