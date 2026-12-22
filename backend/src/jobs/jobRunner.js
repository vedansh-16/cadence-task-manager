import crypto from 'node:crypto';
import { Job } from './models/job.model.js';
import { User } from '../modules/auth/models/user.model.js';
import { Organization } from '../modules/organizations/models/organization.model.js';
import { OrganizationMember } from '../modules/organizations/models/organizationMember.model.js';
import { Project } from '../modules/projects/models/project.model.js';
import { ProjectMember } from '../modules/projects/models/projectMember.model.js';
import { Task } from '../modules/tasks/models/task.model.js';
import { Comment } from '../modules/comments/models/comment.model.js';
import { Attachment } from '../modules/attachments/models/attachment.model.js';
import { createNotificationIdempotent } from '../modules/notifications/services/notification.helper.js';
import { sendEmail, buildEmailLayout } from '../config/email.js';
import { deleteObject } from '../config/storage.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

const LEASE_DURATION_MS = 2 * 60 * 1000; // 2 minutes
const DEFAULT_BATCH_SIZE = 25;

/**
 * Atomically claims one due job (pending with runAt <= now, OR leased with expired leaseUntil).
 * Uses findOneAndUpdate so concurrent scheduler invocations never claim the same job.
 */
export async function claimNextJob(now = new Date()) {
  const leaseId = crypto.randomUUID();
  const leaseUntil = new Date(now.getTime() + LEASE_DURATION_MS);

  return Job.findOneAndUpdate(
    {
      $or: [
        { state: 'pending', runAt: { $lte: now } },
        { state: 'leased', leaseUntil: { $lte: now } },
      ],
    },
    {
      $set: {
        state: 'leased',
        leaseId,
        leaseUntil,
      },
      $inc: { attempts: 1 },
    },
    {
      sort: { runAt: 1, createdAt: 1 },
      new: true,
    }
  );
}

/**
 * Processes a bounded batch of due jobs with lease locking, retry backoff, and suppression checks.
 */
export async function runJobBatch({ batchSize = DEFAULT_BATCH_SIZE, now = new Date() } = {}) {
  const stats = { claimed: 0, sent: 0, suppressed: 0, failed: 0, retried: 0 };
  const limit = Math.min(Math.max(1, Number(batchSize) || DEFAULT_BATCH_SIZE), 100);

  for (let i = 0; i < limit; i++) {
    const job = await claimNextJob(now);
    if (!job) break;
    stats.claimed += 1;

    try {
      const outcome = await executeJob(job, now);
      await Job.updateOne(
        { _id: job._id, leaseId: job.leaseId },
        {
          $set: {
            state: outcome?.suppressed ? 'cancelled' : 'sent',
            sentAt: outcome?.suppressed ? null : new Date(),
            leaseUntil: null,
            leaseId: null,
            lastError: outcome?.suppressed ? outcome.reason : null,
          },
        }
      );
      if (outcome?.suppressed) {
        stats.suppressed += 1;
      } else {
        stats.sent += 1;
      }
    } catch (err) {
      const errorMessage = String(err?.message || err).slice(0, 1000);
      const exhausted = job.attempts >= (job.maxAttempts || 5);
      // Exponential backoff: 2m, 4m, 8m, 16m, capped at 60m
      const backoffMs = Math.min(Math.pow(2, job.attempts) * 60 * 1000, 60 * 60 * 1000);

      await Job.updateOne(
        { _id: job._id, leaseId: job.leaseId },
        {
          $set: {
            state: exhausted ? 'failed' : 'pending',
            runAt: exhausted ? job.runAt : new Date(now.getTime() + backoffMs),
            leaseUntil: null,
            leaseId: null,
            lastError: errorMessage,
          },
        }
      );

      logger.warn(
        { jobId: job._id, type: job.type, attempts: job.attempts, exhausted, error: errorMessage },
        'Background job execution failed'
      );

      if (exhausted) {
        stats.failed += 1;
      } else {
        stats.retried += 1;
      }
    }
  }

  return stats;
}

async function verifyTaskReminderEligibility(payload) {
  const [org, project, task, assignee, orgMember] = await Promise.all([
    Organization.findOne({ _id: payload.orgId, deletedAt: null }).lean(),
    Project.findOne({ _id: payload.projectId, orgId: payload.orgId, deletedAt: null }).lean(),
    Task.findOne({ _id: payload.taskId, orgId: payload.orgId, deletedAt: null }).lean(),
    User.findOne({ _id: payload.assigneeId, disabled: false }).lean(),
    OrganizationMember.findOne({
      orgId: payload.orgId,
      userId: payload.assigneeId,
      active: true,
    }).lean(),
  ]);

  if (!org || !project || !task || !assignee || !orgMember) {
    return { eligible: false, reason: 'Entity deleted or member inactive' };
  }
  if (project.status === 'archived') {
    return { eligible: false, reason: 'Project is archived' };
  }
  if (task.status === 'completed') {
    return { eligible: false, reason: 'Task already completed' };
  }
  if (!task.assigneeId || String(task.assigneeId) !== String(payload.assigneeId)) {
    return { eligible: false, reason: 'Task reassigned' };
  }
  if (!task.dueAt || new Date(task.dueAt).toISOString() !== payload.dueAt) {
    return { eligible: false, reason: 'Task due date changed' };
  }

  const isOrgAdmin = orgMember.role === 'owner' || orgMember.role === 'admin';
  if (!isOrgAdmin) {
    const projMember = await ProjectMember.findOne({
      orgId: payload.orgId,
      projectId: payload.projectId,
      userId: payload.assigneeId,
    }).lean();
    if (!projMember) {
      return { eligible: false, reason: 'Assignee no longer in project' };
    }
  }

  return { eligible: true, org, project, task, assignee };
}

async function executeJob(job, _now) {
  const p = job.payload || {};

  switch (job.type) {
    case 'send_verification_email': {
      const verifyUrl = `${env.APP_ORIGIN}/verify-email?token=${encodeURIComponent(p.rawToken)}`;
      const { html, text } = buildEmailLayout({
        heading: 'Verify your Cadence email address',
        bodyLines: [
          `Hi ${p.name || 'there'},`,
          'Please confirm your email address to activate your account. This link expires in 24 hours.',
        ],
        actionLabel: 'Verify email',
        actionUrl: verifyUrl,
      });
      await sendEmail({ to: p.email, subject: 'Verify your Cadence account', text, html });
      return { sent: true };
    }

    case 'send_password_reset_email': {
      const resetUrl = `${env.APP_ORIGIN}/reset-password?token=${encodeURIComponent(p.rawToken)}`;
      const { html, text } = buildEmailLayout({
        heading: 'Reset your password',
        bodyLines: [
          `Hi ${p.name || 'there'},`,
          'We received a request to reset your password. This single-use link expires in 1 hour.',
          'If you did not request this, you can safely ignore this message.',
        ],
        actionLabel: 'Reset password',
        actionUrl: resetUrl,
      });
      await sendEmail({ to: p.email, subject: 'Reset your Cadence password', text, html });
      return { sent: true };
    }

    case 'send_invitation_email': {
      const inviteUrl = `${env.APP_ORIGIN}/invitations/accept?token=${encodeURIComponent(p.rawToken)}`;
      const { html, text } = buildEmailLayout({
        heading: `You're invited to join ${p.orgName}`,
        bodyLines: [
          `${p.inviterName} invited you to join ${p.orgName} on Cadence as a ${p.role}.`,
          'Sign in with this exact verified email address to accept or decline. The invitation expires in 7 days.',
        ],
        actionLabel: 'View invitation',
        actionUrl: inviteUrl,
      });
      await sendEmail({ to: p.email, subject: `Invitation to ${p.orgName} on Cadence`, text, html });
      return { sent: true };
    }

    case 'send_task_assigned_email': {
      const [user, task, org, project] = await Promise.all([
        User.findById(p.assigneeId).lean(),
        Task.findOne({ _id: p.taskId, deletedAt: null }).lean(),
        Organization.findOne({ _id: p.orgId, deletedAt: null }).lean(),
        Project.findOne({ _id: p.projectId, deletedAt: null }).lean(),
      ]);
      if (!user || !task || !org || !project) {
        return { suppressed: true, reason: 'Entity no longer exists' };
      }
      if (!task.assigneeId || String(task.assigneeId) !== String(p.assigneeId)) {
        return { suppressed: true, reason: 'Task reassigned before email sent' };
      }
      const taskUrl = `${env.APP_ORIGIN}/w/${org._id}/projects/${project._id}?task=${task._id}`;
      const { html, text } = buildEmailLayout({
        heading: `Task assigned: ${task.title}`,
        bodyLines: [
          `${p.actorName || 'A teammate'} assigned "${task.title}" to you in ${project.name} (${org.name}).`,
          task.dueAt ? `Due (UTC): ${new Date(task.dueAt).toUTCString()}` : 'No due date set.',
        ],
        actionLabel: 'Open task',
        actionUrl: taskUrl,
      });
      await sendEmail({ to: user.email, subject: `Assigned: ${task.title}`, text, html });
      return { sent: true };
    }

    case 'send_task_status_email': {
      const user = await User.findById(p.recipientId).lean();
      if (!user) return { suppressed: true, reason: 'Recipient missing' };
      const taskUrl = `${env.APP_ORIGIN}/w/${p.orgId}/projects/${p.projectId}?task=${p.taskId}`;
      const { html, text } = buildEmailLayout({
        heading: `Status updated: ${p.taskTitle}`,
        bodyLines: [
          `${p.actorName || 'A teammate'} moved "${p.taskTitle}" from ${p.fromStatus} to ${p.toStatus}.`,
        ],
        actionLabel: 'View task',
        actionUrl: taskUrl,
      });
      await sendEmail({ to: user.email, subject: `Task status updated: ${p.taskTitle}`, text, html });
      return { sent: true };
    }

    case 'send_mention_email': {
      const user = await User.findById(p.recipientId).lean();
      if (!user) return { suppressed: true, reason: 'Recipient missing' };
      const taskUrl = `${env.APP_ORIGIN}/w/${p.orgId}/projects/${p.projectId}?task=${p.taskId}`;
      const { html, text } = buildEmailLayout({
        heading: `${p.actorName || 'Someone'} mentioned you`,
        bodyLines: [
          `You were mentioned in a comment on "${p.taskTitle}".`,
          `Preview: "${String(p.excerpt || '').slice(0, 180)}"`,
        ],
        actionLabel: 'Reply on task',
        actionUrl: taskUrl,
      });
      await sendEmail({ to: user.email, subject: `Mentioned on: ${p.taskTitle}`, text, html });
      return { sent: true };
    }

    case 'task_deadline_reminder_24h':
    case 'task_deadline_due':
    case 'task_overdue_notice': {
      const check = await verifyTaskReminderEligibility(p);
      if (!check.eligible) {
        return { suppressed: true, reason: check.reason };
      }
      const { org, project, task, assignee } = check;
      const typeMap = {
        task_deadline_reminder_24h: {
          notifType: 'deadline_reminder_24h',
          subject: `Due in 24 hours: ${task.title}`,
          msg: `"${task.title}" is due in less than 24 hours (${new Date(task.dueAt).toUTCString()}).`,
        },
        task_deadline_due: {
          notifType: 'deadline_due',
          subject: `Task due now: ${task.title}`,
          msg: `"${task.title}" in ${project.name} is due now.`,
        },
        task_overdue_notice: {
          notifType: 'task_overdue',
          subject: `Overdue task: ${task.title}`,
          msg: `"${task.title}" in ${project.name} is now overdue.`,
        },
      };
      const meta = typeMap[job.type];
      await createNotificationIdempotent({
        orgId: org._id,
        userId: assignee._id,
        projectId: project._id,
        taskId: task._id,
        type: meta.notifType,
        eventKey: job.eventKey,
        message: meta.msg,
      });

      const taskUrl = `${env.APP_ORIGIN}/w/${org._id}/projects/${project._id}?task=${task._id}`;
      const { html, text } = buildEmailLayout({
        heading: meta.subject,
        bodyLines: [meta.msg, `Workspace: ${org.name} · Project: ${project.name}`],
        actionLabel: 'Open task',
        actionUrl: taskUrl,
      });
      await sendEmail({ to: assignee.email, subject: meta.subject, text, html });
      return { sent: true };
    }

    case 'cleanup_attachment': {
      const attachment = await Attachment.findById(p.attachmentId);
      if (!attachment) return { suppressed: true, reason: 'Attachment already removed' };
      await deleteObject(attachment.storageKey);
      attachment.status = 'deleted';
      await attachment.save();
      return { sent: true };
    }

    case 'cleanup_project_children': {
      const { orgId, projectId } = p;
      const tasks = await Task.find({ orgId, projectId }).select('_id').lean();
      const taskIds = tasks.map((t) => t._id);
      const now = new Date();
      if (taskIds.length > 0) {
        await Task.updateMany(
          { _id: { $in: taskIds }, deletedAt: null },
          { $set: { deletedAt: now } }
        );
        await Comment.updateMany(
          { orgId, projectId, deletedAt: null },
          { $set: { deletedAt: now } }
        );
        const attachments = await Attachment.find({
          orgId,
          projectId,
          status: { $in: ['pending', 'ready'] },
        }).lean();
        for (const att of attachments) {
          await deleteObject(att.storageKey).catch(() => {});
          await Attachment.updateOne({ _id: att._id }, { $set: { status: 'deleted' } });
        }
      }
      return { sent: true };
    }

    default:
      throw new Error(`Unknown job type: ${job.type}`);
  }
}
