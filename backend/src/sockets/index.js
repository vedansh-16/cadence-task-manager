import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { verifyAccessToken } from '../utils/tokens.js';
import { isValidObjectId, toObjectId } from '../utils/helpers.js';
import { User } from '../modules/auth/models/user.model.js';
import { Session } from '../modules/auth/models/session.model.js';
import { OrganizationMember } from '../modules/organizations/models/organizationMember.model.js';
import { checkProjectAccessPolicy } from '../middleware/tenant.js';
import { logger } from '../utils/logger.js';

let ioInstance = null;

export function orgRoom(orgId) {
  return `org:${String(orgId)}`;
}

export function projectRoom(orgId, projectId) {
  return `project:${String(orgId)}:${String(projectId)}`;
}

export function userRoom(userId) {
  return `user:${String(userId)}`;
}

export function initSocketServer(httpServer) {
  ioInstance = new Server(httpServer, {
    cors: {
      origin: env.ALLOWED_ORIGINS,
      credentials: true,
      methods: ['GET', 'POST'],
    },
    pingInterval: 25000,
    pingTimeout: 20000,
  });

  // Authenticate handshake strictly using short-lived access JWT
  ioInstance.use(async (socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        (socket.handshake.headers.authorization?.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.slice(7).trim()
          : null);

      if (!token) {
        return next(new Error('UNAUTHORIZED'));
      }

      const payload = verifyAccessToken(token);
      if (!isValidObjectId(payload.sub) || !isValidObjectId(payload.sid)) {
        return next(new Error('UNAUTHORIZED'));
      }

      const [user, session] = await Promise.all([
        User.findById(payload.sub).lean(),
        Session.findById(payload.sid).lean(),
      ]);

      if (!user || user.disabled || !session || session.revokedAt || new Date(session.expiresAt) <= new Date()) {
        return next(new Error('UNAUTHORIZED'));
      }

      socket.data.userId = String(user._id);
      socket.data.sessionId = String(session._id);
      socket.data.tokenExp = payload.exp ? payload.exp * 1000 : null;
      return next();
    } catch {
      return next(new Error('UNAUTHORIZED'));
    }
  });

  ioInstance.on('connection', (socket) => {
    const uid = socket.data.userId;
    socket.join(userRoom(uid));

    // Disconnect cleanly when JWT expires so client refreshes token & reconnects
    let expTimer = null;
    if (socket.data.tokenExp) {
      const msUntilExp = Math.max(0, socket.data.tokenExp - Date.now());
      expTimer = setTimeout(() => {
        socket.emit('auth.expired');
        socket.disconnect(true);
      }, msUntilExp);
    }

    // Simple per-socket event throttle
    let eventCount = 0;
    const windowReset = setInterval(() => {
      eventCount = 0;
    }, 10000);

    function allowEvent() {
      eventCount += 1;
      return eventCount <= 40;
    }

    // Join authorized organization room
    socket.on('subscribe:org', async (payload, ack) => {
      try {
        if (!allowEvent()) return ack?.({ ok: false, error: 'RATE_LIMITED' });
        const { orgId } = payload || {};
        if (!isValidObjectId(orgId)) {
          return ack?.({ ok: false, error: 'INVALID_ID' });
        }
        const member = await OrganizationMember.findOne({
          orgId: toObjectId(orgId),
          userId: toObjectId(uid),
          active: true,
        }).lean();

        if (!member) {
          return ack?.({ ok: false, error: 'FORBIDDEN' });
        }

        await socket.join(orgRoom(orgId));
        return ack?.({ ok: true, room: orgRoom(orgId) });
      } catch (err) {
        logger.debug({ err }, 'subscribe:org failed');
        return ack?.({ ok: false, error: 'INTERNAL_ERROR' });
      }
    });

    socket.on('unsubscribe:org', async (payload, ack) => {
      const { orgId } = payload || {};
      if (isValidObjectId(orgId)) {
        await socket.leave(orgRoom(orgId));
      }
      return ack?.({ ok: true });
    });

    // Join authorized project room (SRS: subscribe(projectId, orgId))
    socket.on('subscribe', async (payload, ack) => {
      try {
        if (!allowEvent()) return ack?.({ ok: false, error: 'RATE_LIMITED' });
        const { orgId, projectId } = payload || {};
        if (!isValidObjectId(orgId) || !isValidObjectId(projectId)) {
          return ack?.({ ok: false, error: 'INVALID_ID' });
        }

        const access = await checkProjectAccessPolicy(
          toObjectId(uid),
          toObjectId(orgId),
          toObjectId(projectId)
        );
        if (!access) {
          return ack?.({ ok: false, error: 'FORBIDDEN' });
        }

        await socket.join(projectRoom(orgId, projectId));
        return ack?.({ ok: true, room: projectRoom(orgId, projectId) });
      } catch (err) {
        logger.debug({ err }, 'subscribe failed');
        return ack?.({ ok: false, error: 'INTERNAL_ERROR' });
      }
    });

    socket.on('unsubscribe', async (payload, ack) => {
      const { orgId, projectId } = payload || {};
      if (isValidObjectId(orgId) && isValidObjectId(projectId)) {
        await socket.leave(projectRoom(orgId, projectId));
      }
      return ack?.({ ok: true });
    });

    // Clear all tenant rooms on workspace switch
    socket.on('leave:all', async (ack) => {
      for (const room of socket.rooms) {
        if (room !== socket.id && room !== userRoom(uid)) {
          await socket.leave(room);
        }
      }
      return ack?.({ ok: true });
    });

    socket.on('disconnect', () => {
      if (expTimer) clearTimeout(expTimer);
      clearInterval(windowReset);
    });
  });

  logger.info('Socket.IO server initialized');
  return ioInstance;
}

export function getIO() {
  return ioInstance;
}

/**
 * Emit events strictly after DB commits. Carry only IDs & version (never sensitive full records).
 */
export function emitTaskChanged({ orgId, projectId, taskId, version, boardVersion, action }) {
  if (!ioInstance) return;
  const payload = {
    orgId: String(orgId),
    projectId: String(projectId),
    taskId: taskId ? String(taskId) : null,
    version: version ?? null,
    boardVersion: boardVersion ?? null,
    action: action || 'updated',
    at: new Date().toISOString(),
  };
  ioInstance.to(projectRoom(orgId, projectId)).emit('task.changed', payload);
  ioInstance.to(orgRoom(orgId)).emit('task.changed', payload);
}

export function emitCommentChanged({ orgId, projectId, taskId, commentId, action }) {
  if (!ioInstance) return;
  ioInstance.to(projectRoom(orgId, projectId)).emit('comment.changed', {
    orgId: String(orgId),
    projectId: String(projectId),
    taskId: String(taskId),
    commentId: commentId ? String(commentId) : null,
    action: action || 'created',
    at: new Date().toISOString(),
  });
}

export function emitMembershipChanged({ orgId, projectId = null, userId, action }) {
  if (!ioInstance) return;
  const payload = {
    orgId: String(orgId),
    projectId: projectId ? String(projectId) : null,
    userId: userId ? String(userId) : null,
    action: action || 'updated',
    at: new Date().toISOString(),
  };
  ioInstance.to(orgRoom(orgId)).emit('membership.changed', payload);
  if (projectId) {
    ioInstance.to(projectRoom(orgId, projectId)).emit('membership.changed', payload);
  }
  if (userId) {
    ioInstance.to(userRoom(userId)).emit('membership.changed', payload);
  }
}

export function emitNotificationCreated({ userId, orgId, notificationId }) {
  if (!ioInstance) return;
  ioInstance.to(userRoom(userId)).emit('notification.created', {
    orgId: String(orgId),
    notificationId: notificationId ? String(notificationId) : null,
    at: new Date().toISOString(),
  });
}

/**
 * Evicts a removed member's sockets from org & project rooms immediately.
 */
export async function revokeUserOrgRooms(userId, orgId) {
  if (!ioInstance) return;
  const sockets = await ioInstance.in(userRoom(userId)).fetchSockets();
  const orgPrefix = `org:${String(orgId)}`;
  const projectPrefix = `project:${String(orgId)}:`;
  for (const s of sockets) {
    for (const room of s.rooms) {
      if (room === orgPrefix || room.startsWith(projectPrefix)) {
        await s.leave(room);
      }
    }
    s.emit('membership.revoked', { orgId: String(orgId) });
  }
}

export async function revokeUserProjectRooms(userId, orgId, projectId) {
  if (!ioInstance) return;
  const sockets = await ioInstance.in(userRoom(userId)).fetchSockets();
  const target = projectRoom(orgId, projectId);
  for (const s of sockets) {
    await s.leave(target);
    s.emit('membership.revoked', { orgId: String(orgId), projectId: String(projectId) });
  }
}
