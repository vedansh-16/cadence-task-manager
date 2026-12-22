import { Notification } from '../models/notification.model.js';
import { emitNotificationCreated } from '../../../sockets/index.js';

/**
 * Creates an in-app notification idempotently using unique (userId, eventKey).
 * Silently ignores duplicate key errors (code 11000) so retried jobs never duplicate.
 */
export async function createNotificationIdempotent(
  { orgId, userId, projectId = null, taskId = null, type, eventKey, message },
  session = null
) {
  try {
    const doc = {
      orgId,
      userId,
      projectId,
      taskId,
      type,
      eventKey,
      message: String(message).slice(0, 500),
    };
    let created;
    if (session) {
      [created] = await Notification.create([doc], { session });
    } else {
      created = await Notification.create(doc);
    }
    if (!session && created) {
      emitNotificationCreated({ userId, orgId, notificationId: created._id });
    }
    return { created, duplicate: false };
  } catch (err) {
    if (err.code === 11000) {
      return { created: null, duplicate: true };
    }
    throw err;
  }
}
