import { Task } from '../models/task.model.js';
import { Project } from '../../projects/models/project.model.js';
import { ProjectMember } from '../../projects/models/projectMember.model.js';
import { OrganizationMember } from '../../organizations/models/organizationMember.model.js';
import { Comment } from '../../comments/models/comment.model.js';
import { Attachment } from '../../attachments/models/attachment.model.js';
import { User } from '../../auth/models/user.model.js';
import { withTransaction } from '../../../config/db.js';
import {
  cancelTaskReminderJobs,
  enqueueJob,
  scheduleTaskReminders,
} from '../../../jobs/jobService.js';
import { recordActivity } from '../../notifications/services/activity.service.js';
import { createNotificationIdempotent } from '../../notifications/services/notification.helper.js';
import { emitNotificationCreated, emitTaskChanged } from '../../../sockets/index.js';
import { Errors } from '../../../utils/errors.js';
import {
  decodeCursor,
  encodeCursor,
  escapeRegex,
  isTaskOverdue,
  isValidObjectId,
  toObjectId,
} from '../../../utils/helpers.js';

export const RANK_GAP = 1024;
const MIN_RANK_GAP = 0.001;
const BOARD_MAX_TASKS = 1000;

/**
 * Pure helper for Kanban rank computation (exported for unit tests).
 */
export function computeRankBetween(beforeRank, afterRank) {
  if (beforeRank === null && afterRank === null) return RANK_GAP;
  if (beforeRank === null) return afterRank - RANK_GAP;
  if (afterRank === null) return beforeRank + RANK_GAP;
  return (beforeRank + afterRank) / 2;
}

export function needsRebalance(beforeRank, afterRank) {
  if (beforeRank === null || afterRank === null) return false;
  return Math.abs(afterRank - beforeRank) < MIN_RANK_GAP;
}

async function rebalanceColumnRanks(orgId, projectId, status, session) {
  const tasks = await Task.find({ orgId, projectId, status, deletedAt: null })
    .sort({ rank: 1, _id: 1 })
    .select('_id')
    .session(session)
    .lean();

  let rank = RANK_GAP;
  const ops = tasks.map((t) => {
    const op = {
      updateOne: {
        filter: { _id: t._id },
        update: { $set: { rank } },
      },
    };
    rank += RANK_GAP;
    return op;
  });

  if (ops.length > 0) {
    await Task.bulkWrite(ops, { session });
  }
}

/**
 * Validates assignee has active org membership AND explicit ProjectMember record
 * (even if they are an admin/owner, per SRS Section 02 & FR-04).
 */
async function validateAssigneeMembership(orgId, projectId, assigneeId, session) {
  if (!assigneeId) return null;
  const objId = toObjectId(assigneeId, 'assigneeId');
  const [orgMember, projMember] = await Promise.all([
    OrganizationMember.findOne({ orgId, userId: objId, active: true }).session(session).lean(),
    ProjectMember.findOne({ orgId, projectId, userId: objId }).session(session).lean(),
  ]);

  if (!orgMember || !projMember) {
    throw Errors.unprocessable(
      'Assignee must be an active member of both the workspace and this project',
      [{ field: 'assigneeId', message: 'User is not a member of this project' }],
      'INVALID_ASSIGNEE'
    );
  }
  return objId;
}

function validateDueDates(dueDate, project, { confirmPastDueDate, confirmBeyondProjectDue }, isNew = false) {
  if (!dueDate) return;
  const now = new Date();
  if (isNew && dueDate.getTime() < now.getTime() - 60000 && !confirmPastDueDate) {
    throw Errors.unprocessable(
      'Due date is in the past. Pass confirmPastDueDate: true to confirm.',
      [{ field: 'dueAt', message: 'Due date cannot be in the past without confirmation' }],
      'PAST_DUE_DATE'
    );
  }
  if (project.dueAt && dueDate.getTime() > new Date(project.dueAt).getTime() && !confirmBeyondProjectDue) {
    throw Errors.unprocessable(
      'Task deadline extends beyond the project deadline. Pass confirmBeyondProjectDue: true to confirm.',
      [{ field: 'dueAt', message: 'Exceeds project deadline' }],
      'BEYOND_PROJECT_DEADLINE'
    );
  }
}

async function hydrateTasks(tasks, orgId) {
  if (tasks.length === 0) return [];
  const taskIds = tasks.map((t) => t._id);
  const userIds = Array.from(
    new Set(
      tasks
        .flatMap((t) => [t.assigneeId, t.createdBy])
        .filter(Boolean)
        .map(String)
    )
  );
  const projectIds = Array.from(new Set(tasks.map((t) => String(t.projectId))));

  const [users, projects, commentCounts, attachmentCounts, subtaskCounts] = await Promise.all([
    User.find({ _id: { $in: userIds } })
      .select('name email avatar')
      .lean(),
    Project.find({ _id: { $in: projectIds }, orgId })
      .select('name status')
      .lean(),
    Comment.aggregate([
      { $match: { orgId, taskId: { $in: taskIds }, deletedAt: null } },
      { $group: { _id: '$taskId', count: { $sum: 1 } } },
    ]),
    Attachment.aggregate([
      { $match: { orgId, taskId: { $in: taskIds }, status: 'ready' } },
      { $group: { _id: '$taskId', count: { $sum: 1 } } },
    ]),
    Task.aggregate([
      { $match: { orgId, parentTaskId: { $in: taskIds }, deletedAt: null } },
      {
        $group: {
          _id: '$parentTaskId',
          total: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
        },
      },
    ]),
  ]);

  const userMap = new Map(users.map((u) => [String(u._id), u]));
  const projectMap = new Map(projects.map((p) => [String(p._id), p]));
  const commentMap = new Map(commentCounts.map((c) => [String(c._id), c.count]));
  const attachMap = new Map(attachmentCounts.map((a) => [String(a._id), a.count]));
  const subtaskMap = new Map(subtaskCounts.map((s) => [String(s._id), s]));
  const now = new Date();

  return tasks.map((t) => {
    const assignee = t.assigneeId ? userMap.get(String(t.assigneeId)) : null;
    const creator = userMap.get(String(t.createdBy));
    const project = projectMap.get(String(t.projectId));
    const checklist = t.checklist || [];
    const checklistDone = checklist.filter((i) => i.done).length;
    const sub = subtaskMap.get(String(t._id)) || { total: 0, completed: 0 };

    return {
      id: String(t._id),
      orgId: String(t.orgId),
      projectId: String(t.projectId),
      projectName: project?.name || null,
      projectStatus: project?.status || null,
      title: t.title,
      description: t.description || '',
      assigneeId: t.assigneeId ? String(t.assigneeId) : null,
      assignee: assignee
        ? { id: String(assignee._id), name: assignee.name, email: assignee.email, avatar: assignee.avatar || null }
        : null,
      createdBy: String(t.createdBy),
      creator: creator
        ? { id: String(creator._id), name: creator.name, avatar: creator.avatar || null }
        : null,
      status: t.status,
      priority: t.priority,
      dueAt: t.dueAt,
      completedAt: t.completedAt,
      isOverdue: isTaskOverdue(t, now),
      rank: t.rank,
      version: t.version,
      tags: t.tags || [],
      checklist,
      checklistProgress: { done: checklistDone, total: checklist.length },
      parentTaskId: t.parentTaskId ? String(t.parentTaskId) : null,
      subtaskProgress: { done: sub.completed, total: sub.total },
      commentCount: commentMap.get(String(t._id)) || 0,
      attachmentCount: attachMap.get(String(t._id)) || 0,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    };
  });
}

export async function listTasks(org, project, query) {
  const { q, status, priority, assigneeId, dueBefore, overdue, sort = 'rank', cursor, limit = 25 } = query;
  const filter = { orgId: org._id, projectId: project._id, deletedAt: null };

  if (status) filter.status = status;
  if (priority) filter.priority = priority;
  if (assigneeId) {
    if (assigneeId === 'unassigned') {
      filter.assigneeId = null;
    } else if (isValidObjectId(assigneeId)) {
      filter.assigneeId = toObjectId(assigneeId, 'assigneeId');
    } else {
      throw Errors.badRequest('Invalid assigneeId filter');
    }
  }
  if (dueBefore) {
    filter.dueAt = { ...(filter.dueAt || {}), $lte: new Date(dueBefore) };
  }
  if (overdue === true) {
    filter.status = { $ne: 'completed' };
    filter.dueAt = { ...(filter.dueAt || {}), $ne: null, $lt: new Date() };
  }
  if (q) {
    filter.title = { $regex: escapeRegex(q), $options: 'i' };
  }

  const sortMap = {
    rank: { rank: 1, _id: 1 },
    dueAt: { dueAt: 1, _id: 1 },
    '-dueAt': { dueAt: -1, _id: -1 },
    createdAt: { createdAt: 1, _id: 1 },
    '-createdAt': { createdAt: -1, _id: -1 },
    priority: { priority: 1, _id: 1 },
    '-priority': { priority: -1, _id: -1 },
    updatedAt: { updatedAt: -1, _id: -1 },
  };
  const sortSpec = sortMap[sort] || sortMap.rank;

  let skip = 0;
  if (cursor) {
    const parsed = decodeCursor(cursor);
    if (typeof parsed?.offset === 'number' && parsed.offset >= 0) skip = parsed.offset;
  }

  const docs = await Task.find(filter)
    .sort(sortSpec)
    .skip(skip)
    .limit(limit + 1)
    .lean();

  const hasMore = docs.length > limit;
  const page = hasMore ? docs.slice(0, limit) : docs;
  const hydrated = await hydrateTasks(page, org._id);
  const nextCursor = hasMore ? encodeCursor({ offset: skip + limit, sort }) : null;

  return { data: hydrated, meta: { nextCursor } };
}

export async function getTaskById(org, project, taskIdStr) {
  const taskId = toObjectId(taskIdStr, 'task ID');
  const task = await Task.findOne({
    _id: taskId,
    orgId: org._id,
    projectId: project._id,
    deletedAt: null,
  }).lean();

  if (!task) throw Errors.notFound('Task not found');

  const [hydrated] = await hydrateTasks([task], org._id);
  const subtasks = await Task.find({
    orgId: org._id,
    projectId: project._id,
    parentTaskId: task._id,
    deletedAt: null,
  })
    .sort({ rank: 1, _id: 1 })
    .lean();

  hydrated.subtasks = await hydrateTasks(subtasks, org._id);
  return hydrated;
}

export async function createTask(org, project, actor, payload) {
  const dueDate = payload.dueAt ? new Date(payload.dueAt) : null;
  validateDueDates(dueDate, project, payload, true);

  let notifyUserId = null;

  const task = await withTransaction(async (session) => {
    const assigneeObjId = await validateAssigneeMembership(
      org._id,
      project._id,
      payload.assigneeId,
      session
    );

    if (payload.parentTaskId) {
      const parentId = toObjectId(payload.parentTaskId, 'parentTaskId');
      const parent = await Task.findOne({
        _id: parentId,
        orgId: org._id,
        projectId: project._id,
        deletedAt: null,
      }).session(session);
      if (!parent) {
        throw Errors.unprocessable('Parent task must exist in the same project');
      }
      if (parent.parentTaskId) {
        throw Errors.unprocessable('Subtasks can only be nested one level deep');
      }
    }

    const lastInColumn = await Task.findOne({
      orgId: org._id,
      projectId: project._id,
      status: payload.status || 'todo',
      deletedAt: null,
    })
      .sort({ rank: -1, _id: -1 })
      .select('rank')
      .session(session)
      .lean();

    const rank = lastInColumn ? lastInColumn.rank + RANK_GAP : RANK_GAP;
    const completedAt = payload.status === 'completed' ? new Date() : null;

    const [created] = await Task.create(
      [
        {
          orgId: org._id,
          projectId: project._id,
          title: payload.title,
          description: payload.description || '',
          assigneeId: assigneeObjId,
          createdBy: actor._id,
          status: payload.status || 'todo',
          priority: payload.priority || 'medium',
          dueAt: dueDate,
          completedAt,
          rank,
          version: 0,
          tags: payload.tags || [],
          checklist: payload.checklist || [],
          parentTaskId: payload.parentTaskId ? toObjectId(payload.parentTaskId) : null,
        },
      ],
      { session }
    );

    await Project.updateOne(
      { _id: project._id },
      { $inc: { boardVersion: 1 } },
      { session }
    );

    await recordActivity(
      {
        orgId: org._id,
        projectId: project._id,
        taskId: created._id,
        actorId: actor._id,
        action: 'task.created',
        entityId: created._id,
        changes: { title: created.title, status: created.status, priority: created.priority },
      },
      session
    );

    if (assigneeObjId && String(assigneeObjId) !== String(actor._id)) {
      notifyUserId = String(assigneeObjId);
      await createNotificationIdempotent(
        {
          orgId: org._id,
          userId: assigneeObjId,
          projectId: project._id,
          taskId: created._id,
          type: 'task_assigned',
          eventKey: `assign:${created._id}:${assigneeObjId}:v0`,
          message: `${actor.name} assigned "${created.title}" to you in ${project.name}.`,
        },
        session
      );

      await enqueueJob(
        {
          orgId: org._id,
          type: 'send_task_assigned_email',
          eventKey: `email_assign:${created._id}:${assigneeObjId}:v0`,
          payload: {
            orgId: String(org._id),
            projectId: String(project._id),
            taskId: String(created._id),
            assigneeId: String(assigneeObjId),
            actorName: actor.name,
          },
          runAt: new Date(),
        },
        session
      );
    }

    await scheduleTaskReminders(created, session);
    return created;
  });

  emitTaskChanged({
    orgId: org._id,
    projectId: project._id,
    taskId: task._id,
    version: task.version,
    action: 'created',
  });
  if (notifyUserId) {
    emitNotificationCreated({ userId: notifyUserId, orgId: org._id });
  }

  const [hydrated] = await hydrateTasks([task.toObject()], org._id);
  return hydrated;
}

export async function updateTask(org, project, taskIdStr, actor, canManageProject, payload) {
  const taskId = toObjectId(taskIdStr, 'task ID');
  const notifyUsers = [];

  const updated = await withTransaction(async (session) => {
    const existing = await Task.findOne({
      _id: taskId,
      orgId: org._id,
      projectId: project._id,
      deletedAt: null,
    }).session(session);

    if (!existing) throw Errors.notFound('Task not found');

    // Member permissions: own assigned task, status and checklist ONLY
    if (!canManageProject) {
      if (!existing.assigneeId || String(existing.assigneeId) !== String(actor._id)) {
        throw Errors.forbidden('Members can only update status and checklist on their own assigned tasks');
      }
      const forbiddenFields = Object.keys(payload).filter(
        (k) => !['version', 'status', 'checklist'].includes(k)
      );
      if (forbiddenFields.length > 0) {
        throw Errors.forbidden(
          `Members can only update status and checklist fields (not: ${forbiddenFields.join(', ')})`
        );
      }
    }

    // Optimistic concurrency check
    if (existing.version !== payload.version) {
      throw Errors.conflict(
        'This task was updated by someone else. Please refresh to see the latest version.',
        { currentVersion: existing.version },
        'VERSION_CONFLICT'
      );
    }

    const changes = {};
    const setFields = {};
    const prevAssignee = existing.assigneeId ? String(existing.assigneeId) : null;
    const prevStatus = existing.status;

    if (payload.title !== undefined && payload.title !== existing.title) {
      setFields.title = payload.title;
      changes.title = { from: existing.title, to: payload.title };
    }
    if (payload.description !== undefined && payload.description !== existing.description) {
      setFields.description = payload.description;
      changes.description = 'updated';
    }
    if (payload.priority !== undefined && payload.priority !== existing.priority) {
      setFields.priority = payload.priority;
      changes.priority = { from: existing.priority, to: payload.priority };
    }
    if (payload.tags !== undefined) {
      setFields.tags = payload.tags;
      changes.tags = payload.tags;
    }
    if (payload.checklist !== undefined) {
      setFields.checklist = payload.checklist;
      changes.checklist = `${payload.checklist.filter((c) => c.done).length}/${payload.checklist.length} done`;
    }
    if (payload.parentTaskId !== undefined) {
      if (payload.parentTaskId === null) {
        setFields.parentTaskId = null;
      } else {
        const pid = toObjectId(payload.parentTaskId, 'parentTaskId');
        if (String(pid) === String(existing._id)) {
          throw Errors.unprocessable('A task cannot be its own parent');
        }
        const parent = await Task.findOne({
          _id: pid,
          orgId: org._id,
          projectId: project._id,
          deletedAt: null,
        }).session(session);
        if (!parent || parent.parentTaskId) {
          throw Errors.unprocessable('Invalid parent task (must be a top-level task in the same project)');
        }
        setFields.parentTaskId = pid;
      }
    }
    if (payload.dueAt !== undefined) {
      const nextDue = payload.dueAt ? new Date(payload.dueAt) : null;
      validateDueDates(nextDue, project, payload, false);
      setFields.dueAt = nextDue;
      changes.dueAt = { from: existing.dueAt, to: nextDue };
    }
    if (payload.assigneeId !== undefined) {
      const nextAssigneeObjId = await validateAssigneeMembership(
        org._id,
        project._id,
        payload.assigneeId,
        session
      );
      setFields.assigneeId = nextAssigneeObjId;
      changes.assigneeId = {
        from: prevAssignee,
        to: nextAssigneeObjId ? String(nextAssigneeObjId) : null,
      };
    }
    if (payload.status !== undefined && payload.status !== existing.status) {
      setFields.status = payload.status;
      setFields.completedAt = payload.status === 'completed' ? new Date() : null;
      changes.status = { from: existing.status, to: payload.status };
    }

    const nextVersion = existing.version + 1;
    const saved = await Task.findOneAndUpdate(
      { _id: existing._id, version: payload.version, deletedAt: null },
      {
        $set: setFields,
        $inc: { version: 1 },
      },
      { new: true, session }
    );

    if (!saved) {
      throw Errors.conflict('Task was modified concurrently. Please refresh.', null, 'VERSION_CONFLICT');
    }

    await recordActivity(
      {
        orgId: org._id,
        projectId: project._id,
        taskId: saved._id,
        actorId: actor._id,
        action: setFields.status ? 'task.status_changed' : 'task.updated',
        entityId: saved._id,
        changes,
      },
      session
    );

    // Handle assignment notification & email outbox
    const nextAssignee = saved.assigneeId ? String(saved.assigneeId) : null;
    if (nextAssignee && nextAssignee !== prevAssignee && nextAssignee !== String(actor._id)) {
      notifyUsers.push(nextAssignee);
      await createNotificationIdempotent(
        {
          orgId: org._id,
          userId: saved.assigneeId,
          projectId: project._id,
          taskId: saved._id,
          type: 'task_assigned',
          eventKey: `assign:${saved._id}:${nextAssignee}:v${nextVersion}`,
          message: `${actor.name} assigned "${saved.title}" to you in ${project.name}.`,
        },
        session
      );
      await enqueueJob(
        {
          orgId: org._id,
          type: 'send_task_assigned_email',
          eventKey: `email_assign:${saved._id}:${nextAssignee}:v${nextVersion}`,
          payload: {
            orgId: String(org._id),
            projectId: String(project._id),
            taskId: String(saved._id),
            assigneeId: nextAssignee,
            actorName: actor.name,
          },
          runAt: new Date(),
        },
        session
      );
    }

    // Handle status change notification
    if (setFields.status && setFields.status !== prevStatus) {
      const recipients = new Set();
      if (saved.assigneeId && String(saved.assigneeId) !== String(actor._id)) {
        recipients.add(String(saved.assigneeId));
      }
      if (saved.createdBy && String(saved.createdBy) !== String(actor._id)) {
        recipients.add(String(saved.createdBy));
      }
      for (const recipientId of recipients) {
        notifyUsers.push(recipientId);
        await createNotificationIdempotent(
          {
            orgId: org._id,
            userId: toObjectId(recipientId),
            projectId: project._id,
            taskId: saved._id,
            type: 'task_status_changed',
            eventKey: `status:${saved._id}:${recipientId}:v${nextVersion}`,
            message: `${actor.name} moved "${saved.title}" to ${setFields.status.replace('_', ' ')}.`,
          },
          session
        );
      }
    }

    // Reschedule or cancel reminder jobs if dueAt, assigneeId, or status changed
    if (
      payload.dueAt !== undefined ||
      payload.assigneeId !== undefined ||
      payload.status !== undefined
    ) {
      await scheduleTaskReminders(saved, session);
    }

    return saved;
  });

  emitTaskChanged({
    orgId: org._id,
    projectId: project._id,
    taskId: updated._id,
    version: updated.version,
    action: 'updated',
  });
  for (const uid of new Set(notifyUsers)) {
    emitNotificationCreated({ userId: uid, orgId: org._id });
  }

  const [hydrated] = await hydrateTasks([updated.toObject()], org._id);
  return hydrated;
}

export async function deleteTask(org, project, taskIdStr, actorId, version) {
  const taskId = toObjectId(taskIdStr, 'task ID');
  const now = new Date();

  await withTransaction(async (session) => {
    const query = { _id: taskId, orgId: org._id, projectId: project._id, deletedAt: null };
    if (version !== undefined) query.version = version;

    const task = await Task.findOneAndUpdate(
      query,
      { $set: { deletedAt: now }, $inc: { version: 1 } },
      { new: true, session }
    );

    if (!task) {
      const exists = await Task.exists({ _id: taskId, orgId: org._id, projectId: project._id, deletedAt: null });
      if (exists) {
        throw Errors.conflict('Task was modified concurrently. Please refresh before deleting.', null, 'VERSION_CONFLICT');
      }
      throw Errors.notFound('Task not found');
    }

    // Soft-delete direct subtasks and cancel pending reminders
    await Task.updateMany(
      { orgId: org._id, projectId: project._id, parentTaskId: task._id, deletedAt: null },
      { $set: { deletedAt: now } },
      { session }
    );
    await cancelTaskReminderJobs(task._id, session);
    await Project.updateOne({ _id: project._id }, { $inc: { boardVersion: 1 } }, { session });

    await recordActivity(
      {
        orgId: org._id,
        projectId: project._id,
        taskId: task._id,
        actorId,
        action: 'task.deleted',
        entityId: task._id,
        changes: { title: task.title },
      },
      session
    );
  });

  emitTaskChanged({ orgId: org._id, projectId: project._id, taskId, action: 'deleted' });
}

export async function getProjectBoard(org, project, { assigneeId, priority }) {
  const filter = { orgId: org._id, projectId: project._id, deletedAt: null };
  if (assigneeId) {
    if (assigneeId === 'unassigned') filter.assigneeId = null;
    else if (isValidObjectId(assigneeId)) filter.assigneeId = toObjectId(assigneeId);
    else throw Errors.badRequest('Invalid assigneeId');
  }
  if (priority) filter.priority = priority;

  const totalCount = await Task.countDocuments(filter);
  if (totalCount > BOARD_MAX_TASKS) {
    throw Errors.unprocessable(
      `Board view exceeds the ${BOARD_MAX_TASKS}-task limit (${totalCount} tasks). Apply filters or switch to List view.`,
      { totalCount, maxBoardTasks: BOARD_MAX_TASKS },
      'BOARD_OVERFLOW'
    );
  }

  const tasks = await Task.find(filter).sort({ rank: 1, _id: 1 }).lean();
  const hydrated = await hydrateTasks(tasks, org._id);

  const columns = {
    todo: [],
    in_progress: [],
    in_review: [],
    completed: [],
  };
  for (const t of hydrated) {
    if (columns[t.status]) columns[t.status].push(t);
  }

  return {
    boardVersion: project.boardVersion,
    projectStatus: project.status,
    filtered: Boolean(assigneeId || priority),
    totalTasks: hydrated.length,
    columns,
  };
}

/**
 * Serialized Kanban move using project.boardVersion AND task.version inside a MongoDB transaction.
 * Computes numeric gap rank between beforeId (task above) and afterId (task below).
 */
export async function moveTaskOnBoard(org, project, taskIdStr, actor, canManageProject, payload) {
  const taskId = toObjectId(taskIdStr, 'task ID');
  const { status: targetStatus, beforeId, afterId, version, boardVersion } = payload;

  const result = await withTransaction(async (session) => {
    // 1. Serialize concurrent board moves using boardVersion compare-and-set
    const lockedProject = await Project.findOneAndUpdate(
      { _id: project._id, orgId: org._id, boardVersion, deletedAt: null },
      { $inc: { boardVersion: 1 } },
      { new: true, session }
    );
    if (!lockedProject) {
      throw Errors.conflict(
        'The board was updated by another team member. Refreshing board state.',
        null,
        'BOARD_VERSION_CONFLICT'
      );
    }

    // 2. Load and authorize task
    const task = await Task.findOne({
      _id: taskId,
      orgId: org._id,
      projectId: project._id,
      deletedAt: null,
    }).session(session);
    if (!task) throw Errors.notFound('Task not found');

    if (!canManageProject && (!task.assigneeId || String(task.assigneeId) !== String(actor._id))) {
      throw Errors.forbidden('Members can only move their own assigned tasks');
    }

    if (task.version !== version) {
      throw Errors.conflict(
        'This task was updated concurrently. Refreshing board state.',
        { currentVersion: task.version },
        'VERSION_CONFLICT'
      );
    }

    // 3. Look up neighbor tasks in target column
    const [beforeTask, afterTask] = await Promise.all([
      beforeId
        ? Task.findOne({
            _id: toObjectId(beforeId, 'beforeId'),
            orgId: org._id,
            projectId: project._id,
            status: targetStatus,
            deletedAt: null,
          })
            .select('rank')
            .session(session)
            .lean()
        : null,
      afterId
        ? Task.findOne({
            _id: toObjectId(afterId, 'afterId'),
            orgId: org._id,
            projectId: project._id,
            status: targetStatus,
            deletedAt: null,
          })
            .select('rank')
            .session(session)
            .lean()
        : null,
    ]);

    let beforeRank = beforeTask ? beforeTask.rank : null;
    const afterRank = afterTask ? afterTask.rank : null;

    // If neither neighbor given and target column already has tasks, place at end
    if (beforeRank === null && afterRank === null) {
      const last = await Task.findOne({
        orgId: org._id,
        projectId: project._id,
        status: targetStatus,
        _id: { $ne: task._id },
        deletedAt: null,
      })
        .sort({ rank: -1, _id: -1 })
        .select('rank')
        .session(session)
        .lean();
      if (last) {
        beforeRank = last.rank;
      }
    }

    // Rebalance if gap between neighbors collapsed
    let newRank = computeRankBetween(beforeRank, afterRank);
    if (needsRebalance(beforeRank, afterRank)) {
      await rebalanceColumnRanks(org._id, project._id, targetStatus, session);
      const [reBefore, reAfter] = await Promise.all([
        beforeId
          ? Task.findById(toObjectId(beforeId)).select('rank').session(session).lean()
          : null,
        afterId
          ? Task.findById(toObjectId(afterId)).select('rank').session(session).lean()
          : null,
      ]);
      newRank = computeRankBetween(reBefore?.rank ?? null, reAfter?.rank ?? null);
    }

    const statusChanged = task.status !== targetStatus;
    const prevStatus = task.status;

    task.status = targetStatus;
    task.rank = newRank;
    task.version += 1;
    if (statusChanged) {
      task.completedAt = targetStatus === 'completed' ? new Date() : null;
    }
    await task.save({ session });

    if (statusChanged) {
      await recordActivity(
        {
          orgId: org._id,
          projectId: project._id,
          taskId: task._id,
          actorId: actor._id,
          action: 'task.moved',
          entityId: task._id,
          changes: { from: prevStatus, to: targetStatus },
        },
        session
      );
      await scheduleTaskReminders(task, session);
    }

    return {
      id: String(task._id),
      status: task.status,
      rank: task.rank,
      version: task.version,
      completedAt: task.completedAt,
      boardVersion: lockedProject.boardVersion,
    };
  });

  emitTaskChanged({
    orgId: org._id,
    projectId: project._id,
    taskId: result.id,
    version: result.version,
    boardVersion: result.boardVersion,
    action: 'moved',
  });

  return result;
}

export async function getMyTasks(org, userId, orgRole, query) {
  const { status, priority, q, dueBefore, tab = 'active', cursor, limit = 25 } = query;
  const isOrgAdmin = orgRole === 'owner' || orgRole === 'admin';

  // Ensure tasks come only from non-deleted, accessible projects
  const projFilter = { orgId: org._id, deletedAt: null };
  if (!isOrgAdmin) {
    const memberships = await ProjectMember.find({ orgId: org._id, userId })
      .select('projectId')
      .lean();
    const visibleIds = memberships.map((m) => m.projectId);
    if (visibleIds.length === 0) return { data: [], meta: { nextCursor: null } };
    projFilter._id = { $in: visibleIds };
  }

  const projects = await Project.find(projFilter).select('_id').lean();
  const visibleProjectIds = projects.map((p) => p._id);
  if (visibleProjectIds.length === 0) return { data: [], meta: { nextCursor: null } };

  const filter = {
    orgId: org._id,
    projectId: { $in: visibleProjectIds },
    assigneeId: userId,
    deletedAt: null,
  };

  const now = new Date();
  if (tab === 'active') {
    filter.status = status || { $ne: 'completed' };
  } else if (tab === 'completed') {
    filter.status = 'completed';
  } else if (tab === 'overdue') {
    filter.status = { $ne: 'completed' };
    filter.dueAt = { $ne: null, $lt: now };
  } else if (tab === 'upcoming') {
    const sevenDays = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    filter.status = { $ne: 'completed' };
    filter.dueAt = { $gte: now, $lte: sevenDays };
  } else if (status) {
    filter.status = status;
  }

  if (priority) filter.priority = priority;
  if (dueBefore) {
    filter.dueAt = { ...(filter.dueAt || {}), $lte: new Date(dueBefore) };
  }
  if (q) filter.title = { $regex: escapeRegex(q), $options: 'i' };

  let skip = 0;
  if (cursor) {
    const parsed = decodeCursor(cursor);
    if (typeof parsed?.offset === 'number' && parsed.offset >= 0) skip = parsed.offset;
  }

  const docs = await Task.find(filter)
    .sort({ dueAt: 1, updatedAt: -1, _id: 1 })
    .skip(skip)
    .limit(limit + 1)
    .lean();

  const hasMore = docs.length > limit;
  const page = hasMore ? docs.slice(0, limit) : docs;
  const hydrated = await hydrateTasks(page, org._id);
  const nextCursor = hasMore ? encodeCursor({ offset: skip + limit, tab }) : null;

  return { data: hydrated, meta: { nextCursor } };
}
