import { Organization } from '../models/organization.model.js';
import { OrganizationMember } from '../models/organizationMember.model.js';
import { Invitation } from '../models/invitation.model.js';
import { Project } from '../../projects/models/project.model.js';
import { ProjectMember } from '../../projects/models/projectMember.model.js';
import { Task } from '../../tasks/models/task.model.js';
import { User } from '../../auth/models/user.model.js';
import { withTransaction } from '../../../config/db.js';
import { enqueueJob } from '../../../jobs/jobService.js';
import { recordActivity } from '../../notifications/services/activity.service.js';
import { createNotificationIdempotent } from '../../notifications/services/notification.helper.js';
import { emitMembershipChanged, revokeUserOrgRooms } from '../../../sockets/index.js';
import { Errors } from '../../../utils/errors.js';
import { generateOpaqueToken, hashToken } from '../../../utils/tokens.js';
import { decodeCursor, encodeCursor, escapeRegex, toObjectId } from '../../../utils/helpers.js';
import { env } from '../../../config/env.js';

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export async function listUserOrganizations(userId, { cursor, limit = 25 }) {
  const filter = { userId, active: true };
  if (cursor) {
    const parsed = decodeCursor(cursor);
    if (parsed?.id) {
      filter._id = { $lt: toObjectId(parsed.id, 'cursor') };
    }
  }

  const memberships = await OrganizationMember.find(filter)
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();

  const hasMore = memberships.length > limit;
  const page = hasMore ? memberships.slice(0, limit) : memberships;
  const orgIds = page.map((m) => m.orgId);

  const [orgs, memberCounts] = await Promise.all([
    Organization.find({ _id: { $in: orgIds }, deletedAt: null }).lean(),
    OrganizationMember.aggregate([
      { $match: { orgId: { $in: orgIds }, active: true } },
      { $group: { _id: '$orgId', count: { $sum: 1 } } },
    ]),
  ]);

  const orgMap = new Map(orgs.map((o) => [String(o._id), o]));
  const countMap = new Map(memberCounts.map((c) => [String(c._id), c.count]));

  const data = page
    .map((m) => {
      const org = orgMap.get(String(m.orgId));
      if (!org) return null;
      return {
        id: String(org._id),
        name: org.name,
        description: org.description,
        timezone: org.timezone,
        ownerId: String(org.ownerId),
        role: m.role,
        joinedAt: m.joinedAt,
        memberCount: countMap.get(String(org._id)) || 1,
        createdAt: org.createdAt,
        updatedAt: org.updatedAt,
      };
    })
    .filter(Boolean);

  const nextCursor = hasMore ? encodeCursor({ id: String(page[page.length - 1]._id) }) : null;
  return { data, meta: { nextCursor } };
}

export async function createOrganization(userId, { name, description, timezone }) {
  return withTransaction(async (session) => {
    const [org] = await Organization.create(
      [
        {
          name,
          description: description || '',
          ownerId: userId,
          timezone: timezone || 'UTC',
        },
      ],
      { session }
    );

    const [membership] = await OrganizationMember.create(
      [
        {
          orgId: org._id,
          userId,
          role: 'owner',
          joinedAt: new Date(),
          active: true,
        },
      ],
      { session }
    );

    await recordActivity(
      {
        orgId: org._id,
        actorId: userId,
        action: 'organization.created',
        entityId: org._id,
        changes: { name: org.name },
      },
      session
    );

    return {
      id: String(org._id),
      name: org.name,
      description: org.description,
      timezone: org.timezone,
      ownerId: String(org.ownerId),
      role: membership.role,
      memberCount: 1,
      createdAt: org.createdAt,
      updatedAt: org.updatedAt,
    };
  });
}

export async function getOrganizationDetails(org, orgRole) {
  const [memberCount, projectCount] = await Promise.all([
    OrganizationMember.countDocuments({ orgId: org._id, active: true }),
    Project.countDocuments({ orgId: org._id, deletedAt: null }),
  ]);

  return {
    id: String(org._id),
    name: org.name,
    description: org.description,
    timezone: org.timezone,
    ownerId: String(org.ownerId),
    role: orgRole,
    memberCount,
    projectCount,
    createdAt: org.createdAt,
    updatedAt: org.updatedAt,
  };
}

export async function updateOrganization(org, actorId, updates) {
  const allowed = {};
  if (updates.name !== undefined) allowed.name = updates.name;
  if (updates.description !== undefined) allowed.description = updates.description;
  if (updates.timezone !== undefined) allowed.timezone = updates.timezone;

  const updated = await Organization.findOneAndUpdate(
    { _id: org._id, deletedAt: null },
    { $set: allowed },
    { new: true, runValidators: true }
  ).lean();

  if (!updated) throw Errors.notFound('Organization not found');

  await recordActivity({
    orgId: org._id,
    actorId,
    action: 'organization.updated',
    entityId: org._id,
    changes: allowed,
  });

  return {
    id: String(updated._id),
    name: updated.name,
    description: updated.description,
    timezone: updated.timezone,
    ownerId: String(updated.ownerId),
    createdAt: updated.createdAt,
    updatedAt: updated.updatedAt,
  };
}

export async function deleteOrganization(org, actorId, { confirmName }) {
  if (confirmName !== org.name) {
    throw Errors.unprocessable(
      'Confirmation name does not match the organization name',
      [{ field: 'confirmName', message: 'Must match the workspace name exactly' }],
      'CONFIRMATION_MISMATCH'
    );
  }

  const now = new Date();
  const memberIds = await withTransaction(async (session) => {
    await Organization.updateOne({ _id: org._id }, { $set: { deletedAt: now } }, { session });
    const members = await OrganizationMember.find({ orgId: org._id, active: true })
      .select('userId')
      .session(session)
      .lean();

    await OrganizationMember.updateMany(
      { orgId: org._id, active: true },
      { $set: { active: false } },
      { session }
    );
    await Project.updateMany(
      { orgId: org._id, deletedAt: null },
      { $set: { deletedAt: now } },
      { session }
    );
    await Task.updateMany(
      { orgId: org._id, deletedAt: null },
      { $set: { deletedAt: now } },
      { session }
    );
    await Invitation.updateMany(
      { orgId: org._id, status: 'pending' },
      { $set: { status: 'revoked' } },
      { session }
    );
    await recordActivity(
      {
        orgId: org._id,
        actorId,
        action: 'organization.deleted',
        entityId: org._id,
      },
      session
    );
    return members.map((m) => String(m.userId));
  });

  for (const uid of memberIds) {
    await revokeUserOrgRooms(uid, org._id);
  }
}

/**
 * Atomically transfers workspace ownership to another active member and demotes former owner to admin.
 */
export async function transferOwnership(org, currentOwnerId, targetUserIdStr) {
  const targetUserId = toObjectId(targetUserIdStr, 'targetUserId');
  if (String(targetUserId) === String(currentOwnerId)) {
    throw Errors.unprocessable('You are already the owner of this organization');
  }

  const result = await withTransaction(async (session) => {
    const targetMember = await OrganizationMember.findOne({
      orgId: org._id,
      userId: targetUserId,
      active: true,
    }).session(session);

    if (!targetMember) {
      throw Errors.unprocessable('Target user must be an active member of this organization');
    }

    // Demote former owner first so partial unique index (orgId where role='owner' & active=true) stays valid
    const demoted = await OrganizationMember.findOneAndUpdate(
      { orgId: org._id, userId: currentOwnerId, role: 'owner', active: true },
      { $set: { role: 'admin' } },
      { new: true, session }
    );
    if (!demoted) {
      throw Errors.forbidden('Only the current owner can transfer ownership');
    }

    const promoted = await OrganizationMember.findOneAndUpdate(
      { orgId: org._id, userId: targetUserId, active: true },
      { $set: { role: 'owner' } },
      { new: true, session }
    );

    const updatedOrg = await Organization.findOneAndUpdate(
      { _id: org._id, ownerId: currentOwnerId, deletedAt: null },
      { $set: { ownerId: targetUserId } },
      { new: true, session }
    );

    if (!updatedOrg) {
      throw Errors.conflict('Ownership changed concurrently');
    }

    await recordActivity(
      {
        orgId: org._id,
        actorId: currentOwnerId,
        action: 'organization.ownership_transferred',
        entityId: org._id,
        changes: { fromUserId: String(currentOwnerId), toUserId: String(targetUserId) },
      },
      session
    );

    await createNotificationIdempotent(
      {
        orgId: org._id,
        userId: targetUserId,
        type: 'ownership_transferred',
        eventKey: `owner_transfer:${org._id}:${targetUserId}:${Date.now()}`,
        message: `You are now the owner of "${org.name}".`,
      },
      session
    );

    return {
      ownerId: String(updatedOrg.ownerId),
      formerOwnerRole: demoted.role,
      newOwnerRole: promoted.role,
    };
  });

  emitMembershipChanged({ orgId: org._id, userId: targetUserId, action: 'ownership_transferred' });
  return result;
}

export async function listOrgMembers(orgId, { search, cursor, limit = 50 }) {
  const members = await OrganizationMember.find({ orgId, active: true })
    .sort({ joinedAt: 1, _id: 1 })
    .lean();

  const userIds = members.map((m) => m.userId);
  const userQuery = { _id: { $in: userIds }, disabled: false };
  if (search) {
    const safe = escapeRegex(search);
    userQuery.$or = [
      { name: { $regex: safe, $options: 'i' } },
      { email: { $regex: safe, $options: 'i' } },
    ];
  }

  const [users, projectCounts] = await Promise.all([
    User.find(userQuery).select('name email avatar timezone verifiedAt').lean(),
    ProjectMember.aggregate([
      { $match: { orgId, userId: { $in: userIds } } },
      { $group: { _id: '$userId', count: { $sum: 1 } } },
    ]),
  ]);

  const userMap = new Map(users.map((u) => [String(u._id), u]));
  const projCountMap = new Map(projectCounts.map((p) => [String(p._id), p.count]));

  let rows = members
    .map((m) => {
      const u = userMap.get(String(m.userId));
      if (!u) return null;
      return {
        userId: String(u._id),
        name: u.name,
        email: u.email,
        avatar: u.avatar || null,
        timezone: u.timezone || 'UTC',
        role: m.role,
        joinedAt: m.joinedAt,
        projectCount: projCountMap.get(String(u._id)) || 0,
      };
    })
    .filter(Boolean);

  let startIdx = 0;
  if (cursor) {
    const parsed = decodeCursor(cursor);
    if (typeof parsed?.offset === 'number' && parsed.offset >= 0) {
      startIdx = parsed.offset;
    }
  }

  const slice = rows.slice(startIdx, startIdx + limit + 1);
  const hasMore = slice.length > limit;
  rows = hasMore ? slice.slice(0, limit) : slice;
  const nextCursor = hasMore ? encodeCursor({ offset: startIdx + limit }) : null;

  return { data: rows, meta: { nextCursor } };
}

export async function updateMemberRole(org, actorId, targetUserIdStr, newRole) {
  const targetUserId = toObjectId(targetUserIdStr, 'userId');
  const member = await OrganizationMember.findOne({
    orgId: org._id,
    userId: targetUserId,
    active: true,
  });

  if (!member) throw Errors.notFound('Member not found');
  if (member.role === 'owner') {
    throw Errors.forbidden('Cannot change the owner role. Transfer ownership instead.');
  }
  if (String(targetUserId) === String(actorId)) {
    throw Errors.forbidden('You cannot change your own role');
  }

  const oldRole = member.role;
  member.role = newRole;
  await member.save();

  await recordActivity({
    orgId: org._id,
    actorId,
    action: 'member.role_updated',
    entityId: member._id,
    changes: { userId: String(targetUserId), from: oldRole, to: newRole },
  });

  emitMembershipChanged({ orgId: org._id, userId: targetUserId, action: 'role_updated' });

  return {
    userId: String(targetUserId),
    role: member.role,
    joinedAt: member.joinedAt,
  };
}

export async function removeOrgMember(org, actorId, actorRole, targetUserIdStr) {
  const targetUserId = toObjectId(targetUserIdStr, 'userId');

  await withTransaction(async (session) => {
    const target = await OrganizationMember.findOne({
      orgId: org._id,
      userId: targetUserId,
      active: true,
    }).session(session);

    if (!target) throw Errors.notFound('Member not found');
    if (target.role === 'owner') {
      throw Errors.forbidden('The organization owner cannot be removed');
    }
    if (target.role === 'admin' && actorRole !== 'owner') {
      throw Errors.forbidden('Only the organization owner can remove admins');
    }

    // SRS Section 12: 409 until manager reassigns/unassigns active tasks
    const activeTasks = await Task.countDocuments({
      orgId: org._id,
      assigneeId: targetUserId,
      status: { $ne: 'completed' },
      deletedAt: null,
    }).session(session);

    if (activeTasks > 0) {
      throw Errors.conflict(
        `This member has ${activeTasks} active assigned task(s). Reassign or unassign them before removing.`,
        { activeTaskCount: activeTasks },
        'ACTIVE_TASKS_EXIST'
      );
    }

    target.active = false;
    await target.save({ session });
    await ProjectMember.deleteMany({ orgId: org._id, userId: targetUserId }, { session });

    await recordActivity(
      {
        orgId: org._id,
        actorId,
        action: 'member.removed',
        entityId: target._id,
        changes: { userId: String(targetUserId), role: target.role },
      },
      session
    );
  });

  await revokeUserOrgRooms(targetUserId, org._id);
  emitMembershipChanged({ orgId: org._id, userId: targetUserId, action: 'removed' });
}

export async function leaveOrganization(org, userId, orgRole) {
  if (orgRole === 'owner') {
    throw Errors.conflict(
      'As the workspace owner, you must transfer ownership or delete the workspace before leaving.',
      null,
      'OWNER_CANNOT_LEAVE'
    );
  }

  await withTransaction(async (session) => {
    const activeTasks = await Task.countDocuments({
      orgId: org._id,
      assigneeId: userId,
      status: { $ne: 'completed' },
      deletedAt: null,
    }).session(session);

    if (activeTasks > 0) {
      throw Errors.conflict(
        `You have ${activeTasks} active assigned task(s). Ask a manager to reassign them before leaving.`,
        { activeTaskCount: activeTasks },
        'ACTIVE_TASKS_EXIST'
      );
    }

    await OrganizationMember.updateOne(
      { orgId: org._id, userId, active: true },
      { $set: { active: false } },
      { session }
    );
    await ProjectMember.deleteMany({ orgId: org._id, userId }, { session });

    await recordActivity(
      {
        orgId: org._id,
        actorId: userId,
        action: 'member.left',
        entityId: userId,
      },
      session
    );
  });

  await revokeUserOrgRooms(userId, org._id);
  emitMembershipChanged({ orgId: org._id, userId, action: 'left' });
}

export async function listInvitations(orgId, { status, cursor, limit = 25 }) {
  const filter = { orgId };
  if (status) filter.status = status;
  if (cursor) {
    const parsed = decodeCursor(cursor);
    if (parsed?.id) filter._id = { $lt: toObjectId(parsed.id, 'cursor') };
  }

  // Opportunistically mark overdue pending invites expired in query projection
  const docs = await Invitation.find(filter)
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();

  const hasMore = docs.length > limit;
  const page = hasMore ? docs.slice(0, limit) : docs;
  const now = new Date();

  const inviterIds = Array.from(new Set(page.map((i) => String(i.inviterId))));
  const inviters = await User.find({ _id: { $in: inviterIds } })
    .select('name email')
    .lean();
  const inviterMap = new Map(inviters.map((u) => [String(u._id), u]));

  const data = page.map((i) => {
    const isExpired = i.status === 'pending' && new Date(i.expiresAt) <= now;
    const inviter = inviterMap.get(String(i.inviterId));
    return {
      id: String(i._id),
      email: i.email,
      role: i.role,
      status: isExpired ? 'expired' : i.status,
      expiresAt: i.expiresAt,
      inviter: inviter ? { id: String(inviter._id), name: inviter.name, email: inviter.email } : null,
      createdAt: i.createdAt,
    };
  });

  const nextCursor = hasMore ? encodeCursor({ id: String(page[page.length - 1]._id) }) : null;
  return { data, meta: { nextCursor } };
}

export async function createInvitation(org, inviter, { email, role }) {
  if (role === 'admin' && inviter.role !== 'owner') {
    throw Errors.forbidden('Only the organization owner can invite admins');
  }

  const normalizedEmail = email.toLowerCase().trim();

  // Reject if already an active org member
  const existingUser = await User.findOne({ email: normalizedEmail }).lean();
  if (existingUser) {
    const existingMember = await OrganizationMember.findOne({
      orgId: org._id,
      userId: existingUser._id,
      active: true,
    }).lean();
    if (existingMember) {
      throw Errors.conflict('This user is already an active member of the workspace', null, 'ALREADY_MEMBER');
    }
  }

  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);

  const invitation = await withTransaction(async (session) => {
    // Expire any stale pending invite for same (orgId, email) before reissue
    const existingPending = await Invitation.findOne({
      orgId: org._id,
      email: normalizedEmail,
      status: 'pending',
    }).session(session);

    if (existingPending) {
      if (existingPending.expiresAt > now) {
        throw Errors.conflict(
          'A pending invitation already exists for this email address',
          { invitationId: String(existingPending._id) },
          'INVITATION_PENDING'
        );
      }
      existingPending.status = 'expired';
      await existingPending.save({ session });
    }

    const [created] = await Invitation.create(
      [
        {
          orgId: org._id,
          email: normalizedEmail,
          role,
          inviterId: inviter.user._id,
          tokenHash,
          status: 'pending',
          expiresAt,
        },
      ],
      { session }
    );

    await enqueueJob(
      {
        orgId: org._id,
        type: 'send_invitation_email',
        eventKey: `invite:${created._id}`,
        payload: {
          orgId: String(org._id),
          orgName: org.name,
          inviterName: inviter.user.name,
          email: normalizedEmail,
          role,
          rawToken,
        },
        runAt: now,
      },
      session
    );

    await recordActivity(
      {
        orgId: org._id,
        actorId: inviter.user._id,
        action: 'invitation.created',
        entityId: created._id,
        changes: { email: normalizedEmail, role },
      },
      session
    );

    return created;
  });

  return {
    id: String(invitation._id),
    email: invitation.email,
    role: invitation.role,
    status: invitation.status,
    expiresAt: invitation.expiresAt,
    createdAt: invitation.createdAt,
    ...(env.IS_PROD ? {} : { _devInviteToken: rawToken }),
  };
}

export async function revokeInvitation(org, actorId, actorRole, invitationIdStr) {
  const invitationId = toObjectId(invitationIdStr, 'invitation ID');
  const invite = await Invitation.findOne({ _id: invitationId, orgId: org._id });
  if (!invite) throw Errors.notFound('Invitation not found');
  if (invite.status !== 'pending') {
    throw Errors.conflict('Only pending invitations can be revoked');
  }
  if (invite.role === 'admin' && actorRole !== 'owner') {
    throw Errors.forbidden('Only the organization owner can revoke admin invitations');
  }

  invite.status = 'revoked';
  await invite.save();

  await recordActivity({
    orgId: org._id,
    actorId,
    action: 'invitation.revoked',
    entityId: invite._id,
    changes: { email: invite.email },
  });
}

export async function inspectInvitation(rawToken, user) {
  const tokenHash = hashToken(rawToken);
  const invite = await Invitation.findOne({ tokenHash }).lean();
  if (!invite) throw Errors.notFound('Invitation not found');

  if (invite.email.toLowerCase() !== user.email.toLowerCase()) {
    throw Errors.forbidden('This invitation was sent to a different email address', 'EMAIL_MISMATCH');
  }

  if (invite.status === 'expired' || (invite.status === 'pending' && new Date(invite.expiresAt) <= new Date())) {
    throw Errors.gone('This invitation has expired', 'INVITATION_EXPIRED');
  }
  if (invite.status !== 'pending') {
    throw Errors.conflict(`This invitation has already been ${invite.status}`, null, 'INVITATION_NOT_PENDING');
  }

  const [org, inviter] = await Promise.all([
    Organization.findOne({ _id: invite.orgId, deletedAt: null }).select('name description').lean(),
    User.findById(invite.inviterId).select('name email').lean(),
  ]);

  if (!org) throw Errors.notFound('The organization for this invitation no longer exists');

  return {
    id: String(invite._id),
    orgId: String(org._id),
    orgName: org.name,
    orgDescription: org.description || '',
    role: invite.role,
    email: invite.email,
    expiresAt: invite.expiresAt,
    inviterName: inviter?.name || 'A workspace administrator',
  };
}

export async function acceptInvitation(rawToken, user) {
  if (!user.verifiedAt) {
    throw Errors.forbidden('Please verify your email address before accepting invitations', 'EMAIL_NOT_VERIFIED');
  }

  const tokenHash = hashToken(rawToken);
  const now = new Date();

  const membership = await withTransaction(async (session) => {
    const invite = await Invitation.findOne({ tokenHash }).session(session);
    if (!invite) throw Errors.notFound('Invitation not found');

    if (invite.email.toLowerCase() !== user.email.toLowerCase()) {
      throw Errors.forbidden('This invitation belongs to a different email address', 'EMAIL_MISMATCH');
    }

    if (invite.status === 'expired' || (invite.status === 'pending' && invite.expiresAt <= now)) {
      if (invite.status === 'pending') {
        invite.status = 'expired';
        await invite.save({ session });
      }
      throw Errors.gone('This invitation has expired', 'INVITATION_EXPIRED');
    }

    if (invite.status !== 'pending') {
      throw Errors.conflict(
        `This invitation has already been ${invite.status}`,
        null,
        'INVITATION_ALREADY_USED'
      );
    }

    const org = await Organization.findOne({ _id: invite.orgId, deletedAt: null }).session(session);
    if (!org) throw Errors.notFound('Organization no longer exists');

    invite.status = 'accepted';
    await invite.save({ session });

    // Upsert membership cleanly (reactivate if previously removed)
    const member = await OrganizationMember.findOneAndUpdate(
      { orgId: invite.orgId, userId: user._id },
      {
        $set: {
          role: invite.role,
          active: true,
          joinedAt: now,
        },
      },
      { upsert: true, new: true, session }
    );

    await recordActivity(
      {
        orgId: invite.orgId,
        actorId: user._id,
        action: 'invitation.accepted',
        entityId: invite._id,
        changes: { email: invite.email, role: invite.role },
      },
      session
    );

    return {
      orgId: String(invite.orgId),
      orgName: org.name,
      role: member.role,
      joinedAt: member.joinedAt,
    };
  });

  emitMembershipChanged({ orgId: membership.orgId, userId: user._id, action: 'joined' });
  return membership;
}

export async function rejectInvitation(rawToken, user) {
  const tokenHash = hashToken(rawToken);
  const invite = await Invitation.findOne({ tokenHash });
  if (!invite) throw Errors.notFound('Invitation not found');

  if (invite.email.toLowerCase() !== user.email.toLowerCase()) {
    throw Errors.forbidden('This invitation belongs to a different email address', 'EMAIL_MISMATCH');
  }

  if (invite.status !== 'pending') {
    throw Errors.conflict(`This invitation has already been ${invite.status}`);
  }

  invite.status = 'rejected';
  await invite.save();
}
