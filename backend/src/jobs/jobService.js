import { Job } from './models/job.model.js';

const HOUR_MS = 60 * 60 * 1000;

/**
 * Enqueues a durable job idempotently using unique eventKey.
 */
export async function enqueueJob(
  { orgId = null, type, eventKey, payload, runAt = new Date(), maxAttempts = 5 },
  session = null
) {
  const opts = { upsert: true, new: true, setDefaultsOnInsert: true };
  if (session) opts.session = session;

  return Job.findOneAndUpdate(
    { eventKey },
    {
      $setOnInsert: {
        orgId,
        type,
        eventKey,
        payload,
        runAt,
        state: 'pending',
        attempts: 0,
        maxAttempts,
      },
    },
    opts
  );
}

/**
 * Cancels pending reminder jobs for a task (when completed, unassigned, deleted, or dueAt changed).
 */
export async function cancelTaskReminderJobs(taskId, session = null) {
  const filter = {
    'payload.taskId': String(taskId),
    type: {
      $in: ['task_deadline_reminder_24h', 'task_deadline_due', 'task_overdue_notice'],
    },
    state: 'pending',
  };
  const update = { $set: { state: 'cancelled', leaseUntil: null, leaseId: null } };
  if (session) {
    return Job.updateMany(filter, update, { session });
  }
  return Job.updateMany(filter, update);
}

/**
 * Cancels all pending jobs associated with a soft-deleted or archived project.
 */
export async function cancelProjectJobs(projectId, session = null) {
  const filter = {
    'payload.projectId': String(projectId),
    type: {
      $in: ['task_deadline_reminder_24h', 'task_deadline_due', 'task_overdue_notice'],
    },
    state: 'pending',
  };
  const update = { $set: { state: 'cancelled', leaseUntil: null, leaseId: null } };
  if (session) {
    return Job.updateMany(filter, update, { session });
  }
  return Job.updateMany(filter, update);
}

/**
 * Schedules deadline reminders (dueAt - 24h, dueAt, dueAt + 1h overdue) for a task.
 * Skips elapsed pre-reminders for short deadlines per SRS Section 16.
 * Idempotent by (taskId, assigneeId, dueIso, type).
 */
export async function scheduleTaskReminders(task, session = null, now = new Date()) {
  await cancelTaskReminderJobs(task._id, session);

  if (!task.dueAt || !task.assigneeId || task.status === 'completed' || task.deletedAt) {
    return;
  }

  const dueDate = new Date(task.dueAt);
  const dueIso = dueDate.toISOString();
  const basePayload = {
    orgId: String(task.orgId),
    projectId: String(task.projectId),
    taskId: String(task._id),
    assigneeId: String(task.assigneeId),
    dueAt: dueIso,
    taskTitle: task.title,
  };

  // 24h pre-reminder (skip if already past!)
  const pre24At = new Date(dueDate.getTime() - 24 * HOUR_MS);
  if (pre24At.getTime() > now.getTime()) {
    await enqueueJob(
      {
        orgId: task.orgId,
        type: 'task_deadline_reminder_24h',
        eventKey: `rem24:${task._id}:${task.assigneeId}:${dueIso}`,
        payload: basePayload,
        runAt: pre24At,
      },
      session
    );
  }

  // Due-at reminder
  if (dueDate.getTime() > now.getTime() - 2 * HOUR_MS) {
    await enqueueJob(
      {
        orgId: task.orgId,
        type: 'task_deadline_due',
        eventKey: `due:${task._id}:${task.assigneeId}:${dueIso}`,
        payload: basePayload,
        runAt: dueDate,
      },
      session
    );
  }

  // Overdue notice (1 minute past dueAt)
  const overdueAt = new Date(dueDate.getTime() + 60 * 1000);
  await enqueueJob(
    {
      orgId: task.orgId,
      type: 'task_overdue_notice',
      eventKey: `overdue:${task._id}:${task.assigneeId}:${dueIso}`,
      payload: basePayload,
      runAt: overdueAt,
    },
    session
  );
}
