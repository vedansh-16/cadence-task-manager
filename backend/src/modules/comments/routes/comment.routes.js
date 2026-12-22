import { Router } from 'express';
import { z } from 'zod';
import { Comment } from '../models/comment.model.js';
import { Task } from '../../tasks/models/task.model.js';
import { ProjectMember } from '../../projects/models/projectMember.model.js';
import { OrganizationMember } from '../../organizations/models/organizationMember.model.js';
import { User } from '../../auth/models/user.model.js';
import { requireAuth } from '../../../middleware/auth.js';
import {
  requireOrgAccess,
  requireProjectAccess,
  rejectArchivedProject,
} from '../../../middleware/tenant.js';
import { validate } from '../../../middleware/validate.js';
import { objectIdSchema } from '../../../utils/constants.js';
import { asyncHandler, Errors, sendSuccess } from '../../../utils/errors.js';
import { decodeCursor, encodeCursor, toObjectId } from '../../../utils/helpers.js';
import { recordActivity } from '../../notifications/services/activity.service.js';
import { createNotificationIdempotent } from '../../notifications/services/notification.helper.js';
import { enqueueJob } from '../../../jobs/jobService.js';
import { emitCommentChanged, emitNotificationCreated } from '../../../sockets/index.js';

const createCommentSchema = z
  .object({
    body: z.string().trim().min(1, 'Comment cannot be empty').max(5000),
    mentions: z.array(objectIdSchema).max(20).optional().default([]),
  })
  .strict();

const updateCommentSchema = z
  .object({
    body: z.string().trim().min(1, 'Comment cannot be empty').max(5000),
    mentions: z.array(objectIdSchema).max(20).optional(),
  })
  .strict();

const listQuerySchema = z
  .object({
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).optional().default(50),
  })
  .strict();

async function ensureTask(orgId, projectId, taskIdStr) {
  const taskId = toObjectId(taskIdStr, 'task ID');
  const task = await Task.findOne({ _id: taskId, orgId, projectId, deletedAt: null }).lean();
  if (!task) throw Errors.notFound('Task not found');
  return task;
}

async function filterValidProjectMentions(orgId, projectId, mentionIds) {
  if (!mentionIds || mentionIds.length === 0) return [];
  const uniqueIds = Array.from(new Set(mentionIds.map(String))).map((id) => toObjectId(id));
  const [projMembers, orgAdmins] = await Promise.all([
    ProjectMember.find({ orgId, projectId, userId: { $in: uniqueIds } })
      .select('userId')
      .lean(),
    OrganizationMember.find({
      orgId,
      userId: { $in: uniqueIds },
      role: { $in: ['owner', 'admin'] },
      active: true,
    })
      .select('userId')
      .lean(),
  ]);
  const validSet = new Set([
    ...projMembers.map((m) => String(m.userId)),
    ...orgAdmins.map((m) => String(m.userId)),
  ]);
  return uniqueIds.filter((id) => validSet.has(String(id)));
}

export const commentRouter = Router({ mergeParams: true });
commentRouter.use(requireAuth, requireOrgAccess, requireProjectAccess);

commentRouter.get(
  '/',
  validate({ query: listQuerySchema }),
  asyncHandler(async (req, res) => {
    const task = await ensureTask(req.org._id, req.project._id, req.params.taskId);
    const { cursor, limit } = req.query;

    const filter = { orgId: req.org._id, projectId: req.project._id, taskId: task._id, deletedAt: null };
    if (cursor) {
      const parsed = decodeCursor(cursor);
      if (parsed?.id) filter._id = { $gt: toObjectId(parsed.id, 'cursor') };
    }

    const docs = await Comment.find(filter)
      .sort({ _id: 1 })
      .limit(limit + 1)
      .lean();
    const hasMore = docs.length > limit;
    const page = hasMore ? docs.slice(0, limit) : docs;

    const userIds = Array.from(
      new Set(
        page.flatMap((c) => [String(c.authorId), ...(c.mentions || []).map(String)])
      )
    );
    const users = await User.find({ _id: { $in: userIds } })
      .select('name email avatar')
      .lean();
    const userMap = new Map(users.map((u) => [String(u._id), u]));

    const data = page.map((c) => {
      const author = userMap.get(String(c.authorId));
      return {
        id: String(c._id),
        taskId: String(c.taskId),
        body: c.body,
        author: author
          ? { id: String(author._id), name: author.name, email: author.email, avatar: author.avatar || null }
          : null,
        mentions: (c.mentions || []).map((mid) => {
          const mu = userMap.get(String(mid));
          return mu ? { id: String(mu._id), name: mu.name } : { id: String(mid), name: 'Member' };
        }),
        editedAt: c.editedAt,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      };
    });

    const nextCursor = hasMore ? encodeCursor({ id: String(page[page.length - 1]._id) }) : null;
    return sendSuccess(res, data, 200, { nextCursor });
  })
);

commentRouter.post(
  '/',
  rejectArchivedProject,
  validate({ body: createCommentSchema }),
  asyncHandler(async (req, res) => {
    const task = await ensureTask(req.org._id, req.project._id, req.params.taskId);
    const validMentions = await filterValidProjectMentions(
      req.org._id,
      req.project._id,
      req.body.mentions
    );

    const comment = await Comment.create({
      orgId: req.org._id,
      projectId: req.project._id,
      taskId: task._id,
      authorId: req.user._id,
      body: req.body.body,
      mentions: validMentions,
    });

    await recordActivity({
      orgId: req.org._id,
      projectId: req.project._id,
      taskId: task._id,
      actorId: req.user._id,
      action: 'comment.added',
      entityId: comment._id,
    });

    // Notify mentioned participants (excluding actor)
    const notifyTargets = new Set(
      validMentions.map(String).filter((id) => id !== String(req.user._id))
    );
    for (const targetId of notifyTargets) {
      await createNotificationIdempotent({
        orgId: req.org._id,
        userId: toObjectId(targetId),
        projectId: req.project._id,
        taskId: task._id,
        type: 'comment_mention',
        eventKey: `mention:${comment._id}:${targetId}`,
        message: `${req.user.name} mentioned you on "${task.title}".`,
      });
      await enqueueJob({
        orgId: req.org._id,
        type: 'send_mention_email',
        eventKey: `email_mention:${comment._id}:${targetId}`,
        payload: {
          orgId: String(req.org._id),
          projectId: String(req.project._id),
          taskId: String(task._id),
          taskTitle: task.title,
          recipientId: targetId,
          actorName: req.user.name,
          excerpt: req.body.body.slice(0, 180),
        },
        runAt: new Date(),
      });
      emitNotificationCreated({ userId: targetId, orgId: req.org._id });
    }

    emitCommentChanged({
      orgId: req.org._id,
      projectId: req.project._id,
      taskId: task._id,
      commentId: comment._id,
      action: 'created',
    });

    return sendSuccess(
      res,
      {
        id: String(comment._id),
        taskId: String(comment.taskId),
        body: comment.body,
        author: {
          id: String(req.user._id),
          name: req.user.name,
          email: req.user.email,
          avatar: req.user.avatar || null,
        },
        mentions: validMentions.map(String),
        editedAt: null,
        createdAt: comment.createdAt,
      },
      201
    );
  })
);

commentRouter.patch(
  '/:id',
  rejectArchivedProject,
  validate({ body: updateCommentSchema }),
  asyncHandler(async (req, res) => {
    const task = await ensureTask(req.org._id, req.project._id, req.params.taskId);
    const comment = await Comment.findOne({
      _id: toObjectId(req.params.id, 'comment ID'),
      orgId: req.org._id,
      projectId: req.project._id,
      taskId: task._id,
      deletedAt: null,
    });
    if (!comment) throw Errors.notFound('Comment not found');
    if (String(comment.authorId) !== String(req.user._id)) {
      throw Errors.forbidden('Only the comment author can edit this comment');
    }

    comment.body = req.body.body;
    if (req.body.mentions !== undefined) {
      comment.mentions = await filterValidProjectMentions(
        req.org._id,
        req.project._id,
        req.body.mentions
      );
    }
    comment.editedAt = new Date();
    await comment.save();

    emitCommentChanged({
      orgId: req.org._id,
      projectId: req.project._id,
      taskId: task._id,
      commentId: comment._id,
      action: 'updated',
    });

    return sendSuccess(res, {
      id: String(comment._id),
      taskId: String(comment.taskId),
      body: comment.body,
      editedAt: comment.editedAt,
      updatedAt: comment.updatedAt,
    });
  })
);

commentRouter.delete(
  '/:id',
  rejectArchivedProject,
  asyncHandler(async (req, res) => {
    const task = await ensureTask(req.org._id, req.project._id, req.params.taskId);
    const comment = await Comment.findOne({
      _id: toObjectId(req.params.id, 'comment ID'),
      orgId: req.org._id,
      projectId: req.project._id,
      taskId: task._id,
      deletedAt: null,
    });
    if (!comment) throw Errors.notFound('Comment not found');

    const isAuthor = String(comment.authorId) === String(req.user._id);
    if (!isAuthor && !req.canManageProject) {
      throw Errors.forbidden('Only the author or a project manager can delete this comment');
    }

    comment.deletedAt = new Date();
    await comment.save();

    emitCommentChanged({
      orgId: req.org._id,
      projectId: req.project._id,
      taskId: task._id,
      commentId: comment._id,
      action: 'deleted',
    });

    return res.status(204).send();
  })
);
