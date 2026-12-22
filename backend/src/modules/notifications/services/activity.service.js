import { ActivityLog } from '../models/activityLog.model.js';

const REDACTED_FIELDS = new Set([
  'password',
  'passwordHash',
  'token',
  'tokenHash',
  'refreshToken',
  'accessToken',
  'secret',
]);

function redactChanges(changes) {
  if (!changes || typeof changes !== 'object') return changes;
  const safe = {};
  for (const [k, v] of Object.entries(changes)) {
    if (REDACTED_FIELDS.has(k)) {
      safe[k] = '[REDACTED]';
    } else if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
      safe[k] = redactChanges(v);
    } else {
      safe[k] = v;
    }
  }
  return safe;
}

export async function recordActivity(
  { orgId, projectId = null, taskId = null, actorId = null, action, entityId, changes = null },
  session = null
) {
  const doc = {
    orgId,
    projectId,
    taskId,
    actorId,
    action,
    entityId,
    changes: redactChanges(changes),
  };
  if (session) {
    const [created] = await ActivityLog.create([doc], { session });
    return created;
  }
  return ActivityLog.create(doc);
}
