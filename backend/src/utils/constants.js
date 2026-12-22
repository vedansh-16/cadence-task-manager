import { z } from 'zod';
import { isValidObjectId, isValidTimezone } from '../utils/helpers.js';

export const TASK_STATUSES = ['todo', 'in_progress', 'in_review', 'completed'];
export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'];
export const PROJECT_STATUSES = ['active', 'on_hold', 'completed', 'archived'];
export const ORG_ROLES = ['owner', 'admin', 'member'];
export const INVITE_ROLES = ['admin', 'member'];
export const PROJECT_ROLES = ['manager', 'member'];
export const INVITE_STATUSES = ['pending', 'accepted', 'rejected', 'expired', 'revoked'];

export const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
];
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5242880 bytes

export const NOTIFICATION_TYPES = [
  'task_assigned',
  'task_status_changed',
  'comment_mention',
  'comment_added',
  'invitation_sent',
  'deadline_reminder_24h',
  'deadline_due',
  'task_overdue',
  'membership_changed',
  'ownership_transferred',
];

export const objectIdSchema = z.string().refine(isValidObjectId, {
  message: 'Invalid ObjectId format',
});

export const timezoneSchema = z.string().trim().refine(isValidTimezone, {
  message: 'Must be a valid IANA timezone',
});

export const passwordSchema = z
  .string()
  .refine((val) => Buffer.byteLength(val, 'utf8') >= 12, {
    message: 'Password must be at least 12 characters',
  })
  .refine((val) => Buffer.byteLength(val, 'utf8') <= 72, {
    message: 'Password must not exceed 72 UTF-8 bytes',
  });

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Please provide a valid email address')
  .max(254);

export const isoDateSchema = z
  .string()
  .datetime({ offset: true, message: 'Date must be a valid ISO 8601 UTC timestamp' })
  .or(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/));
