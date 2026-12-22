import bcrypt from 'bcrypt';
import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { User } from '../models/user.model.js';
import { Session } from '../models/session.model.js';
import { AuthToken } from '../models/authToken.model.js';
import { OAuthState } from '../models/oauthState.model.js';
import { env } from '../../../config/env.js';
import { withTransaction } from '../../../config/db.js';
import { enqueueJob } from '../../../jobs/jobService.js';
import { Errors } from '../../../utils/errors.js';
import {
  generateOpaqueToken,
  hashToken,
  signAccessToken,
  generatePkcePair,
  generateCsrfToken,
} from '../../../utils/tokens.js';

const BCRYPT_ROUNDS = env.IS_TEST ? 4 : 12; // Fast in tests, cost 12 in dev/prod per SRS
const VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 60 * 60 * 1000;
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

const ALLOWED_RETURN_PATHS = new Set(['/workspaces', '/settings/profile', '/dashboard', '/']);

function sanitizeReturnPath(raw) {
  if (!raw || typeof raw !== 'string') return '/workspaces';
  if (ALLOWED_RETURN_PATHS.has(raw)) return raw;
  if (raw.startsWith('/w/') && !raw.includes('//') && !raw.includes('\\')) return raw;
  if (raw.startsWith('/invitations/accept?token=')) return raw;
  return '/workspaces';
}

function getOAuthClient() {
  if (!env.GOOGLE_ENABLED) {
    throw Errors.serviceUnavailable(
      'Google OAuth is not configured on this server (missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)',
      'GOOGLE_OAUTH_DISABLED'
    );
  }
  return new OAuth2Client(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, env.GOOGLE_CALLBACK_URL);
}

function sanitizeUser(user) {
  return {
    id: String(user._id),
    email: user.email,
    name: user.name,
    avatar: user.avatar || null,
    timezone: user.timezone || 'UTC',
    verified: Boolean(user.verifiedAt),
    verifiedAt: user.verifiedAt || null,
    hasPassword: Boolean(user.passwordHash),
    googleLinked: Boolean(user.googleSub),
    createdAt: user.createdAt,
  };
}

async function createSessionForUser(userId, authTimeSec = Math.floor(Date.now() / 1000), familyId = null) {
  const rawRefreshToken = generateOpaqueToken(32);
  const tokenHash = hashToken(rawRefreshToken);
  const resolvedFamilyId = familyId || crypto.randomUUID();
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000);

  const session = await Session.create({
    userId,
    tokenHash,
    familyId: resolvedFamilyId,
    expiresAt,
    authTime: authTimeSec,
  });

  const accessToken = signAccessToken({
    userId,
    sessionId: session._id,
    authTime: authTimeSec,
  });
  const csrfToken = generateCsrfToken();

  return { accessToken, rawRefreshToken, csrfToken, session };
}

export async function registerUser({ name, email, password, timezone }) {
  const normalizedEmail = email.toLowerCase().trim();
  const existing = await User.findOne({ email: normalizedEmail }).lean();
  if (existing) {
    throw Errors.conflict('An account with this email already exists', null, 'EMAIL_TAKEN');
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const rawVerifyToken = generateOpaqueToken(32);
  const tokenHash = hashToken(rawVerifyToken);

  const user = await withTransaction(async (session) => {
    const [createdUser] = await User.create(
      [
        {
          name,
          email: normalizedEmail,
          passwordHash,
          timezone: timezone || 'UTC',
        },
      ],
      { session }
    );

    await AuthToken.create(
      [
        {
          userId: createdUser._id,
          type: 'verify',
          tokenHash,
          expiresAt: new Date(Date.now() + VERIFY_TTL_MS),
        },
      ],
      { session }
    );

    await enqueueJob(
      {
        type: 'send_verification_email',
        eventKey: `verify:${createdUser._id}:${tokenHash.slice(0, 16)}`,
        payload: {
          userId: String(createdUser._id),
          email: normalizedEmail,
          name,
          rawToken: rawVerifyToken,
        },
        runAt: new Date(),
      },
      session
    );

    return createdUser;
  });

  return {
    user: sanitizeUser(user),
    verificationQueued: true,
    // In non-production dev/test mode, omit raw token from prod responses
    ...(env.IS_PROD ? {} : { _devVerificationToken: rawVerifyToken }),
  };
}

export async function verifyEmailToken(rawToken) {
  const tokenHash = hashToken(rawToken);
  const now = new Date();

  return withTransaction(async (session) => {
    const authToken = await AuthToken.findOneAndUpdate(
      {
        tokenHash,
        type: 'verify',
        usedAt: null,
        expiresAt: { $gt: now },
      },
      { $set: { usedAt: now } },
      { new: true, session }
    );

    if (!authToken) {
      throw Errors.gone('Verification link is invalid, already used, or expired', 'TOKEN_INVALID_OR_EXPIRED');
    }

    const user = await User.findByIdAndUpdate(
      authToken.userId,
      { $set: { verifiedAt: now } },
      { new: true, session }
    );

    if (!user) {
      throw Errors.notFound('Account not found');
    }

    return { user: sanitizeUser(user) };
  });
}

export async function resendVerification(email) {
  const normalizedEmail = email.toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail, disabled: false }).lean();

  // Always return generic 202 response to prevent email enumeration
  if (!user || user.verifiedAt) {
    return { queued: true };
  }

  const rawVerifyToken = generateOpaqueToken(32);
  const tokenHash = hashToken(rawVerifyToken);

  await withTransaction(async (session) => {
    // Invalidate previous unused verify tokens
    await AuthToken.updateMany(
      { userId: user._id, type: 'verify', usedAt: null },
      { $set: { usedAt: new Date() } },
      { session }
    );

    await AuthToken.create(
      [
        {
          userId: user._id,
          type: 'verify',
          tokenHash,
          expiresAt: new Date(Date.now() + VERIFY_TTL_MS),
        },
      ],
      { session }
    );

    await enqueueJob(
      {
        type: 'send_verification_email',
        eventKey: `verify:${user._id}:${tokenHash.slice(0, 16)}`,
        payload: {
          userId: String(user._id),
          email: normalizedEmail,
          name: user.name,
          rawToken: rawVerifyToken,
        },
        runAt: new Date(),
      },
      session
    );
  });

  return {
    queued: true,
    ...(env.IS_PROD ? {} : { _devVerificationToken: rawVerifyToken }),
  };
}

export async function loginWithPassword({ email, password }) {
  const normalizedEmail = email.toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');

  if (!user || user.disabled || !user.passwordHash) {
    throw Errors.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    throw Errors.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (!user.verifiedAt) {
    throw Errors.forbidden(
      'Please verify your email address before signing in. You can request a new verification link.',
      'EMAIL_NOT_VERIFIED'
    );
  }

  const { accessToken, rawRefreshToken, csrfToken } = await createSessionForUser(user._id);
  return {
    user: sanitizeUser(user),
    accessToken,
    rawRefreshToken,
    csrfToken,
  };
}

/**
 * Rotates an opaque refresh token. Detects token reuse: if an already-revoked token
 * is presented again, revokes the ENTIRE session family immediately.
 */
export async function rotateRefreshToken(rawRefreshToken) {
  if (!rawRefreshToken) {
    throw Errors.unauthorized('Missing refresh token', 'REFRESH_MISSING');
  }

  const tokenHash = hashToken(rawRefreshToken);
  const now = new Date();
  const existing = await Session.findOne({ tokenHash });

  if (!existing) {
    throw Errors.unauthorized('Invalid refresh token', 'REFRESH_INVALID');
  }

  // Reuse detection: revoked token presented again -> compromise! Revoke whole family!
  if (existing.revokedAt) {
    await Session.updateMany(
      { familyId: existing.familyId, revokedAt: null },
      { $set: { revokedAt: now } }
    );
    throw Errors.unauthorized(
      'Refresh token reuse detected. All sessions in this login family have been revoked.',
      'REFRESH_REUSE_DETECTED'
    );
  }

  if (existing.expiresAt <= now) {
    existing.revokedAt = now;
    await existing.save();
    throw Errors.unauthorized('Refresh token expired', 'REFRESH_EXPIRED');
  }

  const user = await User.findById(existing.userId).select('+passwordHash');
  if (!user || user.disabled) {
    existing.revokedAt = now;
    await existing.save();
    throw Errors.unauthorized('Account unavailable', 'ACCOUNT_DISABLED');
  }

  const rawNewRefresh = generateOpaqueToken(32);
  const newTokenHash = hashToken(rawNewRefresh);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000);

  const newSession = await withTransaction(async (dbSession) => {
    // Atomically revoke only if still unrevoked to handle concurrent refresh races
    const revoked = await Session.findOneAndUpdate(
      { _id: existing._id, revokedAt: null },
      { $set: { revokedAt: now } },
      { new: true, session: dbSession }
    );

    if (!revoked) {
      await Session.updateMany(
        { familyId: existing.familyId, revokedAt: null },
        { $set: { revokedAt: now } },
        { session: dbSession }
      );
      throw Errors.unauthorized('Refresh token already rotated', 'REFRESH_REUSE_DETECTED');
    }

    const [created] = await Session.create(
      [
        {
          userId: user._id,
          tokenHash: newTokenHash,
          familyId: existing.familyId,
          expiresAt,
          authTime: existing.authTime,
        },
      ],
      { session: dbSession }
    );

    await Session.updateOne(
      { _id: existing._id },
      { $set: { replacedBy: created._id } },
      { session: dbSession }
    );

    return created;
  });

  const accessToken = signAccessToken({
    userId: user._id,
    sessionId: newSession._id,
    authTime: newSession.authTime,
  });
  const csrfToken = generateCsrfToken();

  return {
    user: sanitizeUser(user),
    accessToken,
    rawRefreshToken: rawNewRefresh,
    csrfToken,
  };
}

export async function logoutSession(rawRefreshToken) {
  if (!rawRefreshToken) return;
  const tokenHash = hashToken(rawRefreshToken);
  await Session.updateOne(
    { tokenHash, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
}

export async function requestPasswordReset(email) {
  const normalizedEmail = email.toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail, disabled: false }).lean();

  // Always return generic 202 response so attackers cannot probe account existence
  if (!user) {
    return { queued: true };
  }

  const rawResetToken = generateOpaqueToken(32);
  const tokenHash = hashToken(rawResetToken);

  await withTransaction(async (session) => {
    await AuthToken.updateMany(
      { userId: user._id, type: 'reset', usedAt: null },
      { $set: { usedAt: new Date() } },
      { session }
    );

    await AuthToken.create(
      [
        {
          userId: user._id,
          type: 'reset',
          tokenHash,
          expiresAt: new Date(Date.now() + RESET_TTL_MS),
        },
      ],
      { session }
    );

    await enqueueJob(
      {
        type: 'send_password_reset_email',
        eventKey: `reset:${user._id}:${tokenHash.slice(0, 16)}`,
        payload: {
          userId: String(user._id),
          email: normalizedEmail,
          name: user.name,
          rawToken: rawResetToken,
        },
        runAt: new Date(),
      },
      session
    );
  });

  return {
    queued: true,
    ...(env.IS_PROD ? {} : { _devResetToken: rawResetToken }),
  };
}

export async function resetPassword({ token, newPassword }) {
  const tokenHash = hashToken(token);
  const now = new Date();
  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

  await withTransaction(async (session) => {
    const authToken = await AuthToken.findOneAndUpdate(
      {
        tokenHash,
        type: 'reset',
        usedAt: null,
        expiresAt: { $gt: now },
      },
      { $set: { usedAt: now } },
      { new: true, session }
    );

    if (!authToken) {
      throw Errors.gone('Password reset link is invalid, already used, or expired', 'TOKEN_INVALID_OR_EXPIRED');
    }

    const user = await User.findByIdAndUpdate(
      authToken.userId,
      { $set: { passwordHash } },
      { new: true, session }
    );
    if (!user) {
      throw Errors.notFound('Account not found');
    }

    // Revoke ALL active sessions upon password reset
    await Session.updateMany(
      { userId: user._id, revokedAt: null },
      { $set: { revokedAt: now } },
      { session }
    );
  });
}

export async function getUserProfile(userId) {
  const user = await User.findById(userId).select('+passwordHash').lean();
  if (!user) throw Errors.notFound('User not found');
  return sanitizeUser(user);
}

export async function updateUserProfile(userId, updates) {
  const allowed = {};
  if (updates.name !== undefined) allowed.name = updates.name;
  if (updates.avatar !== undefined) allowed.avatar = updates.avatar;
  if (updates.timezone !== undefined) allowed.timezone = updates.timezone;

  const user = await User.findByIdAndUpdate(userId, { $set: allowed }, { new: true, runValidators: true }).select(
    '+passwordHash'
  );
  if (!user) throw Errors.notFound('User not found');
  return sanitizeUser(user);
}

/**
 * Initiates Google OAuth 2.0 authorization code flow with PKCE, state, and nonce.
 */
export async function buildGoogleAuthUrl({ returnTo = '/workspaces', linkUserId = null } = {}) {
  const client = getOAuthClient();
  const state = generateOpaqueToken(24);
  const nonce = generateOpaqueToken(24);
  const { verifier, challenge } = generatePkcePair();

  await OAuthState.create({
    stateHash: hashToken(state),
    codeVerifier: verifier,
    nonce,
    returnTo: sanitizeReturnPath(returnTo),
    linkUserId: linkUserId || null,
    expiresAt: new Date(Date.now() + OAUTH_STATE_TTL_MS),
  });

  const url = client.generateAuthUrl({
    access_type: 'online',
    scope: ['openid', 'email', 'profile'],
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });

  return url;
}

/**
 * Handles Google OAuth callback.
 * Validates state, PKCE code_verifier, ID token signature, issuer, audience, nonce, and verified email.
 * NEVER silently links an existing password account — requires explicit authenticated linking.
 */
export async function handleGoogleCallback({ code, state }) {
  if (!code || !state) {
    throw Errors.badRequest('Missing OAuth code or state', null, 'OAUTH_INVALID_CALLBACK');
  }

  const stateDoc = await OAuthState.findOneAndDelete({
    stateHash: hashToken(state),
    expiresAt: { $gt: new Date() },
  });

  if (!stateDoc) {
    throw Errors.badRequest('Invalid or expired OAuth state', null, 'OAUTH_STATE_MISMATCH');
  }

  const client = getOAuthClient();
  const { tokens } = await client.getToken({
    code,
    codeVerifier: stateDoc.codeVerifier,
  });

  if (!tokens.id_token) {
    throw Errors.unauthorized('Google did not return an identity token', 'OAUTH_NO_ID_TOKEN');
  }

  const ticket = await client.verifyIdToken({
    idToken: tokens.id_token,
    audience: env.GOOGLE_CLIENT_ID,
  });
  const payload = ticket.getPayload();

  if (!payload || payload.nonce !== stateDoc.nonce) {
    throw Errors.unauthorized('OAuth nonce verification failed', 'OAUTH_NONCE_MISMATCH');
  }
  if (!payload.email_verified || !payload.email || !payload.sub) {
    throw Errors.unauthorized('Google account email must be verified', 'OAUTH_UNVERIFIED_EMAIL');
  }

  const googleSub = String(payload.sub);
  const googleEmail = String(payload.email).toLowerCase().trim();

  // Explicit account linking flow
  if (stateDoc.linkUserId) {
    const existingSubUser = await User.findOne({ googleSub }).lean();
    if (existingSubUser && String(existingSubUser._id) !== String(stateDoc.linkUserId)) {
      throw Errors.conflict('This Google account is already linked to another user', null, 'OAUTH_ALREADY_LINKED');
    }
    const user = await User.findByIdAndUpdate(
      stateDoc.linkUserId,
      {
        $set: {
          googleSub,
          verifiedAt: new Date(),
        },
      },
      { new: true }
    );
    if (!user) throw Errors.notFound('User not found');
    const { rawRefreshToken, csrfToken } = await createSessionForUser(user._id);
    return {
      returnTo: stateDoc.returnTo || '/settings/profile',
      rawRefreshToken,
      csrfToken,
      linked: true,
    };
  }

  // Standard sign-in flow: match strictly by googleSub first
  let user = await User.findOne({ googleSub });
  if (!user) {
    const existingEmailUser = await User.findOne({ email: googleEmail }).lean();
    if (existingEmailUser) {
      // SRS requirement: NEVER silently merge/link into an existing password account!
      throw Errors.conflict(
        'An account with this email already exists. Please sign in with your password and link Google from Profile Settings.',
        null,
        'OAUTH_LINK_REQUIRED'
      );
    }

    user = await User.create({
      email: googleEmail,
      name: String(payload.name || googleEmail.split('@')[0]).slice(0, 80),
      avatar: payload.picture || null,
      googleSub,
      verifiedAt: new Date(),
      timezone: 'UTC',
    });
  }

  if (user.disabled) {
    throw Errors.unauthorized('Account is disabled', 'ACCOUNT_DISABLED');
  }

  const { rawRefreshToken, csrfToken } = await createSessionForUser(user._id);
  return {
    returnTo: stateDoc.returnTo || '/workspaces',
    rawRefreshToken,
    csrfToken,
    linked: false,
  };
}
