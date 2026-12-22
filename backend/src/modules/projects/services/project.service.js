import { Project } from '../models/project.model.js';
import { ProjectMember } from '../models/projectMember.model.js';
import { OrganizationMember } from '../../organizations/models/organizationMember.model.js';
import { Task } from '../../tasks/models/task.model.js';
import { User } from '../../auth/models/user.model.js';
import { withTransaction } from '../../../config/db.js';
import { cancelProjectJobs, enqueueJob } from '../../../jobs/jobService.js';
import { recordActivity } from '../../notifications/services/activity.service.js';
import { emitMembershipChanged, revokeUserProjectRooms } from '../../../sockets/index.js';
import { Errors } from '../../../utils/errors.js';
import { decodeCursor, encodeCursor, escapeRegex, toObjectId } from '../../../utils/helpers.js';

async function buildProjectMetricsMap(orgId, projectIds) {
  if (projectIds.length === 0) return new Map();
  const now = new Date();
  const rows = await Task.aggregate([
    { $match: { orgId, projectId: { $in: projectIds }, deletedAt: null } },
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
  ]);

  const map = new Map();
  for (const r of rows) {
    map.set(String(r._id), {
      totalTasks: r.total,
      completedTasks: r.completed,
      overdueTasks: r.overdue,
      progress: r.total > 0 ? Math.round((r.completed / r.total) * 100) : 0,
    });
  }
  return map;
}

async function buildProjectMembersSummaryMap(orgId, projectIds) {
  if (projectIds.length === 0) return new Map();
  const members = await ProjectMember.find({ orgId, projectId: { $in: projectIds } }).lean();
  const userIds = Array.from(new Set(members.map((m) => String(m.userId))));
  const users = await User.find({ _id: { $in: userIds } })
    .select('name email avatar')
    .lean();
  const userMap = new Map(users.map((u) => [String(u._id), u]));

  const map = new Map();
  for (const m of members) {
    const key = String(m.projectId);
    const list = map.get(key) || [];
    const u = userMap.get(String(m.userId));
    if (u) {
      list.push({
        userId: String(u._id),
        name: u.name,
        email: u.email,
        avatar: u.avatar || null,
        role: m.role,
      });
    }
    map.set(key, list);
  }
  return map;
}

export async function listProjects(org, userId, orgRole, { status, priority, search, cursor, limit = 25 }) {
  const isOrgAdmin = orgRole === 'owner' || orgRole === 'admin';
  const filter = { orgId: org._id, deletedAt: null };

  if (!isOrgAdmin) {
    const memberships = await ProjectMember.find({ orgId: org._id, userId })
      .select('projectId')
      .lean();
    const visibleIds = memberships.map((m) => m.projectId);
    if (visibleIds.length === 0) {
      return { data: [], meta: { nextCursor: null } };
    }
    filter._id = { $in: visibleIds };
  }

  if (status) filter.status = status;
  if (priority) filter.priority = priority;
  if (search) {
    const safe = escapeRegex(search);
    filter.$or = [
      { name: { $regex: safe, $options: 'i' } },
      { description: { $regex: safe, $options: 'i' } },
    ];
  }

  if (cursor) {
    const parsed = decodeCursor(cursor);
    if (parsed?.id) {
      const cursorObjId = toObjectId(parsed.id, 'cursor');
      filter.$and = [...(filter.$and || []), { _id: { $lt: cursorObjId } }];
    }
  }

  const projects = await Project.find(filter)
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();

  const hasMore = projects.length > limit;
  const page = hasMore ? projects.slice(0, limit) : projects;
  const projectIds = page.map((p) => p._id);

  const [metricsMap, membersMap] = await Promise.all([
    buildProjectMetricsMap(org._id, projectIds),
    buildProjectMembersSummaryMap(org._id, projectIds),
  ]);

  const data = page.map((p) => {
    const metrics = metricsMap.get(String(p._id)) || {
      totalTasks: 0,
      completedTasks: 0,
      overdueTasks: 0,
      progress: 0,
    };
    const members = membersMap.get(String(p._id)) || [];
    const managers = members.filter((m) => m.role === 'manager');
    const myMembership = members.find((m) => m.userId === String(userId));

    return {
      id: String(p._id),
      orgId: String(p.orgId),
      name: p.name,
      description: p.description,
      priority: p.priority,
      status: p.status,
      dueAt: p.dueAt,
      boardVersion: p.boardVersion,
      createdBy: String(p.createdBy),
      ...metrics,
      memberCount: members.length,
      membersPreview: members.slice(0, 5),
      managers,
      myProjectRole: isOrgAdmin ? 'org_admin' : myMembership?.role || null,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    };
  });

  const nextCursor = hasMore ? encodeCursor({ id: String(page[page.length - 1]._id) }) : null;
  return { data, meta: { nextCursor } };
}

export async function createProject(org, actorId, payload) {
  return withTransaction(async (session) => {
    const [project] = await Project.create(
      [
        {
          orgId: org._id,
          name: payload.name,
          description: payload.description || '',
          createdBy: actorId,
          priority: payload.priority || 'medium',
          status: payload.status || 'active',
          dueAt: payload.dueAt ? new Date(payload.dueAt) : null,
          boardVersion: 0,
        },
      ],
      { session }
    );

    // Explicitly add creator as project manager so they can be assigned tasks too
    await ProjectMember.create(
      [
        {
          orgId: org._id,
          projectId: project._id,
          userId: actorId,
          role: 'manager',
        },
      ],
      { session }
    );

    if (payload.managerId && String(payload.managerId) !== String(actorId)) {
      const mgrOrgMember = await OrganizationMember.findOne({
        orgId: org._id,
        userId: toObjectId(payload.managerId, 'managerId'),
        active: true,
      }).session(session);
      if (!mgrOrgMember) {
        throw Errors.unprocessable('Designated project manager must be an active workspace member');
      }
      await ProjectMember.create(
        [
          {
            orgId: org._id,
            projectId: project._id,
            userId: mgrOrgMember.userId,
            role: 'manager',
          },
        ],
        { session }
      );
    }

    await recordActivity(
      {
        orgId: org._id,
        projectId: project._id,
        actorId,
        action: 'project.created',
        entityId: project._id,
        changes: { name: project.name, priority: project.priority },
      },
      session
    );

    return {
      id: String(project._id),
      orgId: String(project.orgId),
      name: project.name,
      description: project.description,
      priority: project.priority,
      status: project.status,
      dueAt: project.dueAt,
      boardVersion: project.boardVersion,
      totalTasks: 0,
      completedTasks: 0,
      overdueTasks: 0,
      progress: 0,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    };
  });
}

export async function getProjectDetails(org, project, projectRole, canManageProject) {
  const [metricsMap, membersMap] = await Promise.all([
    buildProjectMetricsMap(org._id, [project._id]),
    buildProjectMembersSummaryMap(org._id, [project._id]),
  ]);

  const metrics = metricsMap.get(String(project._id)) || {
    totalTasks: 0,
    completedTasks: 0,
    overdueTasks: 0,
    progress: 0,
  };
  const members = membersMap.get(String(project._id)) || [];

  return {
    id: String(project._id),
    orgId: String(project.orgId),
    name: project.name,
    description: project.description,
    priority: project.priority,
    status: project.status,
    dueAt: project.dueAt,
    boardVersion: project.boardVersion,
    createdBy: String(project.createdBy),
    myProjectRole: projectRole,
    canManageProject,
    ...metrics,
    memberCount: members.length,
    members,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}

export async function updateProject(org, project, actorId, updates) {
  const allowed = {};
  if (updates.name !== undefined) allowed.name = updates.name;
  if (updates.description !== undefined) allowed.description = updates.description;
  if (updates.priority !== undefined) allowed.priority = updates.priority;
  if (updates.status !== undefined) allowed.status = updates.status;
  if (updates.dueAt !== undefined) allowed.dueAt = updates.dueAt ? new Date(updates.dueAt) : null;

  const updated = await Project.findOneAndUpdate(
    { _id: project._id, orgId: org._id, deletedAt: null },
    { $set: allowed },
    { new: true, runValidators: true }
  ).lean();

  if (!updated) throw Errors.notFound('Project not found');

  await recordActivity({
    orgId: org._id,
    projectId: project._id,
    actorId,
    action: 'project.updated',
    entityId: project._id,
    changes: allowed,
  });

  return {
    id: String(updated._id),
    orgId: String(updated.orgId),
    name: updated.name,
    description: updated.description,
    priority: updated.priority,
    status: updated.status,
    dueAt: updated.dueAt,
    boardVersion: updated.boardVersion,
    updatedAt: updated.updatedAt,
  };
}

export async function archiveProject(org, project, actorId) {
  const updated = await withTransaction(async (session) => {
    const p = await Project.findOneAndUpdate(
      { _id: project._id, orgId: org._id, deletedAt: null },
      { $set: { status: 'archived' } },
      { new: true, session }
    ).lean();
    if (!p) throw Errors.notFound('Project not found');

    await cancelProjectJobs(project._id, session);
    await recordActivity(
      {
        orgId: org._id,
        projectId: project._id,
        actorId,
        action: 'project.archived',
        entityId: project._id,
      },
      session
    );
    return p;
  });

  return {
    id: String(updated._id),
    status: updated.status,
    updatedAt: updated.updatedAt,
  };
}

export async function restoreProject(org, project, actorId) {
  const updated = await Project.findOneAndUpdate(
    { _id: project._id, orgId: org._id, deletedAt: null },
    { $set: { status: 'active' } },
    { new: true }
  ).lean();
  if (!updated) throw Errors.notFound('Project not found');

  await recordActivity({
    orgId: org._id,
    projectId: project._id,
    actorId,
    action: 'project.restored',
    entityId: project._id,
  });

  return {
    id: String(updated._id),
    status: updated.status,
    updatedAt: updated.updatedAt,
  };
}

export async function deleteProject(org, project, actorId, { confirmName }) {
  if (confirmName !== project.name) {
    throw Errors.unprocessable(
      'Confirmation name does not match the project name',
      [{ field: 'confirmName', message: 'Must match the project name exactly' }],
      'CONFIRMATION_MISMATCH'
    );
  }

  const now = new Date();
  await withTransaction(async (session) => {
    await Project.updateOne(
      { _id: project._id, orgId: org._id },
      { $set: { deletedAt: now } },
      { session }
    );
    await Task.updateMany(
      { orgId: org._id, projectId: project._id, deletedAt: null },
      { $set: { deletedAt: now } },
      { session }
    );
    await cancelProjectJobs(project._id, session);
    await enqueueJob(
      {
        orgId: org._id,
        type: 'cleanup_project_children',
        eventKey: `cleanup_proj:${project._id}:${now.getTime()}`,
        payload: { orgId: String(org._id), projectId: String(project._id) },
        runAt: now,
      },
      session
    );
    await recordActivity(
      {
        orgId: org._id,
        projectId: project._id,
        actorId,
        action: 'project.deleted',
        entityId: project._id,
        changes: { name: project.name },
      },
      session
    );
  });

  emitMembershipChanged({ orgId: org._id, projectId: project._id, action: 'project_deleted' });
}

export async function listProjectMembers(org, project, { cursor, limit = 50 }) {
  const members = await ProjectMember.find({ orgId: org._id, projectId: project._id })
    .sort({ createdAt: 1 })
    .lean();

  const userIds = members.map((m) => m.userId);
  const [users, orgMembers] = await Promise.all([
    User.find({ _id: { $in: userIds }, disabled: false })
      .select('name email avatar timezone')
      .lean(),
    OrganizationMember.find({ orgId: org._id, userId: { $in: userIds }, active: true })
      .select('userId role')
      .lean(),
  ]);

  const userMap = new Map(users.map((u) => [String(u._id), u]));
  const orgRoleMap = new Map(orgMembers.map((o) => [String(o.userId), o.role]));

  let rows = members
    .map((m) => {
      const u = userMap.get(String(m.userId));
      const oRole = orgRoleMap.get(String(m.userId));
      if (!u || !oRole) return null;
      return {
        userId: String(u._id),
        name: u.name,
        email: u.email,
        avatar: u.avatar || null,
        timezone: u.timezone || 'UTC',
        projectRole: m.role,
        orgRole: oRole,
        addedAt: m.createdAt,
      };
    })
    .filter(Boolean);

  let start = 0;
  if (cursor) {
    const parsed = decodeCursor(cursor);
    if (typeof parsed?.offset === 'number' && parsed.offset >= 0) start = parsed.offset;
  }

  const slice = rows.slice(start, start + limit + 1);
  const hasMore = slice.length > limit;
  rows = hasMore ? slice.slice(0, limit) : slice;
  return { data: rows, meta: { nextCursor: hasMore ? encodeCursor({ offset: start + limit }) : null } };
}

export async function addProjectMember(org, project, actorId, actorProjectRole, { userId, role }) {
  // Per SRS: PM can add members ONLY, not designate other managers
  if (actorProjectRole !== 'org_admin' && role === 'manager') {
    throw Errors.forbidden('Only organization owners or admins can assign project managers');
  }

  const targetUserId = toObjectId(userId, 'userId');
  const orgMember = await OrganizationMember.findOne({
    orgId: org._id,
    userId: targetUserId,
    active: true,
  }).lean();
  if (!orgMember) {
    throw Errors.unprocessable('User must be an active member of this organization first');
  }

  const existing = await ProjectMember.findOne({
    orgId: org._id,
    projectId: project._id,
    userId: targetUserId,
  }).lean();
  if (existing) {
    throw Errors.conflict('User is already a member of this project');
  }

  const member = await ProjectMember.create({
    orgId: org._id,
    projectId: project._id,
    userId: targetUserId,
    role,
  });

  await recordActivity({
    orgId: org._id,
    projectId: project._id,
    actorId,
    action: 'project_member.added',
    entityId: member._id,
    changes: { userId: String(targetUserId), role },
  });

  emitMembershipChanged({
    orgId: org._id,
    projectId: project._id,
    userId: targetUserId,
    action: 'project_member_added',
  });

  const user = await User.findById(targetUserId).select('name email avatar').lean();
  return {
    userId: String(targetUserId),
    name: user?.name || '',
    email: user?.email || '',
    avatar: user?.avatar || null,
    projectRole: member.role,
    orgRole: orgMember.role,
    addedAt: member.createdAt,
  };
}

export async function updateProjectMemberRole(org, project, actorId, targetUserIdStr, role) {
  const targetUserId = toObjectId(targetUserIdStr, 'userId');
  const member = await ProjectMember.findOne({
    orgId: org._id,
    projectId: project._id,
    userId: targetUserId,
  });
  if (!member) throw Errors.notFound('Project member not found');

  const oldRole = member.role;
  member.role = role;
  await member.save();

  await recordActivity({
    orgId: org._id,
    projectId: project._id,
    actorId,
    action: 'project_member.role_updated',
    entityId: member._id,
    changes: { userId: String(targetUserId), from: oldRole, to: role },
  });

  emitMembershipChanged({
    orgId: org._id,
    projectId: project._id,
    userId: targetUserId,
    action: 'project_member_role_updated',
  });

  return {
    userId: String(targetUserId),
    projectRole: member.role,
  };
}

export async function removeProjectMember(org, project, actorId, actorProjectRole, targetUserIdStr) {
  const targetUserId = toObjectId(targetUserIdStr, 'userId');

  await withTransaction(async (session) => {
    const member = await ProjectMember.findOne({
      orgId: org._id,
      projectId: project._id,
      userId: targetUserId,
    }).session(session);
    if (!member) throw Errors.notFound('Project member not found');

    // PM cannot remove managers
    if (actorProjectRole !== 'org_admin' && member.role === 'manager') {
      throw Errors.forbidden('Project managers cannot remove other managers');
    }

    const activeTasks = await Task.countDocuments({
      orgId: org._id,
      projectId: project._id,
      assigneeId: targetUserId,
      status: { $ne: 'completed' },
      deletedAt: null,
    }).session(session);

    if (activeTasks > 0) {
      throw Errors.conflict(
        `This member has ${activeTasks} active task(s) in this project. Reassign or unassign them first.`,
        { activeTaskCount: activeTasks },
        'ACTIVE_TASKS_EXIST'
      );
    }

    await ProjectMember.deleteOne({ _id: member._id }, { session });

    await recordActivity(
      {
        orgId: org._id,
        projectId: project._id,
        actorId,
        action: 'project_member.removed',
        entityId: member._id,
        changes: { userId: String(targetUserId), role: member.role },
      },
      session
    );
  });

  await revokeUserProjectRooms(targetUserId, org._id, project._id);
  emitMembershipChanged({
    orgId: org._id,
    projectId: project._id,
    userId: targetUserId,
    action: 'project_member_removed',
  });
}
