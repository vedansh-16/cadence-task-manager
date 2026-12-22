import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export function generateOpaqueToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

export function signAccessToken({ userId, sessionId, authTime }) {
  const nowSec = Math.floor(Date.now() / 1000);
  return jwt.sign(
    {
      sub: String(userId),
      sid: String(sessionId),
      auth_time: authTime ?? nowSec,
    },
    env.JWT_SECRET,
    {
      algorithm: 'HS256',
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      expiresIn: env.JWT_ACCESS_EXPIRES,
    }
  );
}

export function verifyAccessToken(token) {
  return jwt.verify(token, env.JWT_SECRET, {
    algorithms: ['HS256'],
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
  });
}

export function signDownloadToken({ attachmentId, orgId, projectId, taskId, userId, expiresSec = 120 }) {
  return jwt.sign(
    {
      aid: String(attachmentId),
      oid: String(orgId),
      pid: String(projectId),
      tid: String(taskId),
      uid: String(userId),
      purpose: 'attachment_download',
    },
    env.DOWNLOAD_TOKEN_SECRET,
    {
      algorithm: 'HS256',
      issuer: env.JWT_ISSUER,
      expiresIn: expiresSec,
    }
  );
}

export function verifyDownloadToken(token) {
  const payload = jwt.verify(token, env.DOWNLOAD_TOKEN_SECRET, {
    algorithms: ['HS256'],
    issuer: env.JWT_ISSUER,
  });
  if (payload.purpose !== 'attachment_download') {
    throw new Error('Invalid download token purpose');
  }
  return payload;
}

export function signJobRequest(timestamp, bodyString = '') {
  return crypto
    .createHmac('sha256', env.JOB_SECRET)
    .update(`${timestamp}.${bodyString}`)
    .digest('hex');
}

export function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateCsrfToken() {
  return crypto.randomBytes(24).toString('base64url');
}

export function generatePkcePair() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}
