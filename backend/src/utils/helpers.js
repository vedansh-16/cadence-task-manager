import mongoose from 'mongoose';
import { Errors } from './errors.js';

export function isValidObjectId(value) {
  return typeof value === 'string'
    ? /^[a-fA-F0-9]{24}$/.test(value)
    : value instanceof mongoose.Types.ObjectId;
}

export function toObjectId(value, label = 'ID') {
  if (value instanceof mongoose.Types.ObjectId) return value;
  if (!isValidObjectId(value)) {
    throw Errors.badRequest(`Invalid ${label}`);
  }
  return new mongoose.Types.ObjectId(value);
}

export function escapeRegex(input) {
  return String(input).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function encodeCursor(payload) {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeCursor(cursor) {
  if (!cursor || typeof cursor !== 'string') return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Malformed cursor');
    }
    return parsed;
  } catch {
    throw Errors.badRequest('Invalid pagination cursor', null, 'INVALID_CURSOR');
  }
}

export function isValidTimezone(tz) {
  if (typeof tz !== 'string' || !tz.trim()) return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks whether a plain object contains MongoDB operator keys ($...) or dotted keys.
 */
export function hasUnsafeMongoKeys(value) {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some(hasUnsafeMongoKeys);
  }
  for (const key of Object.keys(value)) {
    if (key.startsWith('$') || key.includes('.')) return true;
    if (hasUnsafeMongoKeys(value[key])) return true;
  }
  return false;
}

export function isTaskOverdue(task, now = new Date()) {
  if (!task || !task.dueAt || task.status === 'completed') return false;
  return new Date(task.dueAt).getTime() < now.getTime();
}

export function clampLimit(raw, defaultLimit = 25, maxLimit = 100) {
  if (raw === undefined || raw === null || raw === '') return defaultLimit;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1 || num > maxLimit) {
    throw Errors.badRequest(`limit must be an integer between 1 and ${maxLimit}`);
  }
  return num;
}
