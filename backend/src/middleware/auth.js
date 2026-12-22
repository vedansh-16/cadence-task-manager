import { verifyAccessToken } from '../utils/tokens.js';
import { Errors } from '../utils/errors.js';
import { User } from '../modules/auth/models/user.model.js';
import { Session } from '../modules/auth/models/session.model.js';
import { isValidObjectId } from '../utils/helpers.js';

const RECENT_AUTH_MAX_AGE_SECONDS = 15 * 60; // 15 minutes

/**
 * Authenticates requests strictly via Authorization: Bearer <access JWT>.
 * Verifies user still exists, is active, and session is unrevoked.
 */
export async function requireAuth(req, _res, next) {
  try {
    const authHeader = req.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw Errors.unauthorized('Missing or malformed authorization header');
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw Errors.unauthorized('Missing access token');
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch (err) {
      if (err.name === 'TokenExpiredError') {
        throw Errors.unauthorized('Access token expired', 'TOKEN_EXPIRED');
      }
      throw Errors.unauthorized('Invalid access token', 'TOKEN_INVALID');
    }

    if (!isValidObjectId(payload.sub) || !isValidObjectId(payload.sid)) {
      throw Errors.unauthorized('Invalid token claims', 'TOKEN_INVALID');
    }

    const [user, session] = await Promise.all([
      User.findById(payload.sub).lean(),
      Session.findById(payload.sid).lean(),
    ]);

    if (!user || user.disabled) {
      throw Errors.unauthorized('Account is unavailable', 'ACCOUNT_DISABLED');
    }

    if (!session || session.revokedAt || new Date(session.expiresAt) <= new Date()) {
      throw Errors.unauthorized('Session has been revoked or expired', 'SESSION_REVOKED');
    }

    req.user = user;
    req.session = session;
    req.authTime = payload.auth_time || session.authTime || 0;
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Requires recent interactive authentication (within 15 minutes) for sensitive actions
 * such as workspace deletion, ownership transfer, and Google account linking.
 */
export function requireRecentAuth(req, _res, next) {
  const nowSec = Math.floor(Date.now() / 1000);
  if (!req.authTime || nowSec - req.authTime > RECENT_AUTH_MAX_AGE_SECONDS) {
    return next(
      Errors.unauthorized(
        'Please sign in again to confirm your identity for this sensitive action',
        'RECENT_AUTH_REQUIRED'
      )
    );
  }
  return next();
}
