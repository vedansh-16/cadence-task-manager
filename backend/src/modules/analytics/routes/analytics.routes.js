import { Router } from 'express';
import { z } from 'zod';
import { Project } from '../../projects/models/project.model.js';
import { Task } from '../../tasks/models/task.model.js';
import { ActivityLog } from '../../notifications/models/activityLog.model.js';
import { User } from '../../auth/models/user.model.js';
import { requireAuth } from '../../../middleware/auth.js';
import {
  requireOrgAccess,
  requireOrgRoles,
  requireProjectAccess,
} from '../../../middleware/tenant.js';
import { validate } from '../../../middleware/validate.js';
import { asyncHandler, sendSuccess } from '../../../utils/errors.js';
import { isoDateSchema } from '../../../utils/constants.js';

const analyticsQuerySchema = z
  .object({
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
  })
  .strict();

async function computeAggregates(orgId, projectIds, { from, to } = {}) {
  const now = new Date();
  const sevenDays = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  if (projectIds.length === 0) {
    return {
      summary: {
        totalTasks: 0,
        completedTasks: 0,
        pendingTasks: 0,
        overdueTasks: 0,
        completionRate: 0,
      },
      byStatus: [
        { status: 'todo', label: 'To Do', count: 0 },
        { status: 'in_progress', label: 'In Progress', count: 0 },
        { status: 'in_review', label: 'In Review', count: 0 },
        { status: 'completed', label: 'Completed', count: 0 },
      ],
      byPriority: [
        { priority: 'low', label: 'Low', count: 0 },
        { priority: 'medium', label: 'Medium', count: 0 },
        { priority: 'high', label: 'High', count: 0 },
        { priority: 'urgent', label: 'Urgent', count: 0 },
      ],
      workload: [],
      upcomingDeadlines: [],
      projectProgress: [],
    };
  }

  const match = { orgId, projectId: { $in: projectIds }, deletedAt: null };
  if (from || to) {
    match.createdAt = {};
    if (from) match.createdAt.$gte = new Date(from);
    if (to) match.createdAt.$lte = new Date(to);
  }

  const [statusAgg, priorityAgg, workloadAgg, overdueCount, upcomingTasks, projectAgg, projects] =
    await Promise.all([
      Task.aggregate([{ $match: match }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
      Task.aggregate([{ $match: match }, { $group: { _id: '$priority', count: { $sum: 1 } } }]),
      Task.aggregate([
        { $match: match },
        {
          $group: {
            _id: '$assigneeId',
            total: { $sum: 1 },
            pending: { $sum: { $cond: [{ $ne: ['$status', 'completed'] }, 1, 0] } },
            completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
            overdue: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $ne: ['$status', 'completed'] },
                      { $ne: ['$dueAt', null] },
                      { $lt: ['$dueAt', now] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
        { $sort: { pending: -1, total: -1 } },
        { $limit: 20 },
      ]),
      Task.countDocuments({
        ...match,
        status: { $ne: 'completed' },
        dueAt: { $ne: null, $lt: now },
      }),
      Task.find({
        orgId,
        projectId: { $in: projectIds },
        deletedAt: null,
        status: { $ne: 'completed' },
        dueAt: { $gte: now, $lte: sevenDays },
      })
        .sort({ dueAt: 1 })
        .limit(10)
        .select('title projectId assigneeId status priority dueAt')
        .lean(),
      Task.aggregate([
        { $match: match },
        {
          $group: {
            _id: '$projectId',
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
            overdue: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $ne: ['$status', 'completed'] },
                      { $ne: ['$dueAt', null] },
                      { $lt: ['$dueAt', now] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ]),
      Project.find({ _id: { $in: projectIds }, orgId, deletedAt: null })
        .select('name status priority dueAt')
        .lean(),
    ]);

  const statusMap = new Map(statusAgg.map((s) => [s._id, s.count]));
  const priorityMap = new Map(priorityAgg.map((p) => [p._id, p.count]));

  const todo = statusMap.get('todo') || 0;
  const inProgress = statusMap.get('in_progress') || 0;
  const inReview = statusMap.get('in_review') || 0;
  const completed = statusMap.get('completed') || 0;
  const totalTasks = todo + inProgress + inReview + completed;
  const pendingTasks = todo + inProgress + inReview;
  const completionRate = totalTasks > 0 ? Math.round((completed / totalTasks) * 100) : 0;

  const userIds = Array.from(
    new Set([
      ...workloadAgg.map((w) => w._id).filter(Boolean).map(String),
      ...upcomingTasks.map((t) => t.assigneeId).filter(Boolean).map(String),
    ])
  );
  const users = await User.find({ _id: { $in: userIds } })
    .select('name email avatar')
    .lean();
  const userMap = new Map(users.map((u) => [String(u._id), u]));
  const projectMap = new Map(projects.map((p) => [String(p._id), p]));
  const projAggMap = new Map(projectAgg.map((p) => [String(p._id), p]));

  return {
    summary: {
      totalTasks,
      completedTasks: completed,
      pendingTasks,
      overdueTasks: overdueCount,
      completionRate,
    },
    byStatus: [
      { status: 'todo', label: 'To Do', count: todo },
      { status: 'in_progress', label: 'In Progress', count: inProgress },
      { status: 'in_review', label: 'In Review', count: inReview },
      { status: 'completed', label: 'Completed', count: completed },
    ],
    byPriority: [
      { priority: 'low', label: 'Low', count: priorityMap.get('low') || 0 },
      { priority: 'medium', label: 'Medium', count: priorityMap.get('medium') || 0 },
      { priority: 'high', label: 'High', count: priorityMap.get('high') || 0 },
      { priority: 'urgent', label: 'Urgent', count: priorityMap.get('urgent') || 0 },
    ],
    workload: workloadAgg.map((w) => {
      const u = w._id ? userMap.get(String(w._id)) : null;
      return {
        userId: w._id ? String(w._id) : null,
        name: u ? u.name : 'Unassigned',
        avatar: u?.avatar || null,
        total: w.total,
        pending: w.pending,
        completed: w.completed,
        overdue: w.overdue,
      };
    }),
    upcomingDeadlines: upcomingTasks.map((t) => {
      const u = t.assigneeId ? userMap.get(String(t.assigneeId)) : null;
      const p = projectMap.get(String(t.projectId));
      return {
        id: String(t._id),
        title: t.title,
        projectId: String(t.projectId),
        projectName: p?.name || '',
        status: t.status,
        priority: t.priority,
        dueAt: t.dueAt,
        assignee: u ? { id: String(u._id), name: u.name, avatar: u.avatar || null } : null,
      };
    }),
    projectProgress: projects.map((p) => {
      const agg = projAggMap.get(String(p._id)) || { total: 0, completed: 0, overdue: 0 };
      return {
        id: String(p._id),
        name: p.name,
        status: p.status,
        priority: p.priority,
        dueAt: p.dueAt,
        totalTasks: agg.total,
        completedTasks: agg.completed,
        overdueTasks: agg.overdue,
        progress: agg.total > 0 ? Math.round((agg.completed / agg.total) * 100) : 0,
      };
    }),
  };
}

export const orgAnalyticsRouter = Router({ mergeParams: true });
export const projectAnalyticsRouter = Router({ mergeParams: true });

// Mounted at /organizations/:orgId/analytics (owner/admin only per SRS)
orgAnalyticsRouter.use(requireAuth, requireOrgAccess, requireOrgRoles('owner', 'admin'));
orgAnalyticsRouter.get(
  '/',
  validate({ query: analyticsQuerySchema }),
  asyncHandler(async (req, res) => {
    // Excludes archived and soft-deleted projects by default per SRS FR-08
    const activeProjects = await Project.find({
      orgId: req.org._id,
      deletedAt: null,
      status: { $ne: 'archived' },
    })
      .select('_id')
      .lean();
    const projectIds = activeProjects.map((p) => p._id);

    const [aggregates, recentActivityDocs] = await Promise.all([
      computeAggregates(req.org._id, projectIds, req.query),
      ActivityLog.find({ orgId: req.org._id })
        .sort({ _id: -1 })
        .limit(10)
        .lean(),
    ]);

    const actorIds = Array.from(
      new Set(recentActivityDocs.map((a) => a.actorId).filter(Boolean).map(String))
    );
    const actors = await User.find({ _id: { $in: actorIds } })
      .select('name avatar')
      .lean();
    const actorMap = new Map(actors.map((a) => [String(a._id), a]));

    const recentActivity = recentActivityDocs.map((a) => {
      const actor = a.actorId ? actorMap.get(String(a.actorId)) : null;
      return {
        id: String(a._id),
        action: a.action,
        projectId: a.projectId ? String(a.projectId) : null,
        taskId: a.taskId ? String(a.taskId) : null,
        actor: actor ? { id: String(actor._id), name: actor.name, avatar: actor.avatar || null } : { name: 'System' },
        changes: a.changes || null,
        createdAt: a.createdAt,
      };
    });

    return sendSuccess(res, {
      ...aggregates,
      activeProjects: projectIds.length,
      recentActivity,
    });
  })
);

// Mounted at /organizations/:orgId/projects/:projectId/analytics
projectAnalyticsRouter.use(requireAuth, requireOrgAccess, requireProjectAccess);
projectAnalyticsRouter.get(
  '/',
  validate({ query: analyticsQuerySchema }),
  asyncHandler(async (req, res) => {
    const aggregates = await computeAggregates(req.org._id, [req.project._id], req.query);
    return sendSuccess(res, aggregates);
  })
);
