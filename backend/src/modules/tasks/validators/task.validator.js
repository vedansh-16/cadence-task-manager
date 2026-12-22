import { z } from 'zod';
import {
  isoDateSchema,
  objectIdSchema,
  TASK_PRIORITIES,
  TASK_STATUSES,
} from '../../../utils/constants.js';

const checklistItemSchema = z
  .object({
    id: z.string().min(1).max(64),
    text: z.string().trim().min(1, 'Checklist item cannot be empty').max(200),
    done: z.boolean(),
  })
  .strict();

export const createTaskSchema = z
  .object({
    title: z.string().trim().min(1, 'Task title is required').max(160),
    description: z.string().max(10000).optional().default(''),
    assigneeId: objectIdSchema.nullable().optional().default(null),
    status: z.enum(TASK_STATUSES).optional().default('todo'),
    priority: z.enum(TASK_PRIORITIES).optional().default('medium'),
    dueAt: isoDateSchema.nullable().optional().default(null),
    tags: z.array(z.string().trim().min(1).max(32)).max(20).optional().default([]),
    checklist: z.array(checklistItemSchema).max(50).optional().default([]),
    parentTaskId: objectIdSchema.nullable().optional().default(null),
    confirmPastDueDate: z.boolean().optional(),
    confirmBeyondProjectDue: z.boolean().optional(),
  })
  .strict();

export const updateTaskSchema = z
  .object({
    version: z.number().int().min(0, 'Task version is required for optimistic concurrency'),
    title: z.string().trim().min(1).max(160).optional(),
    description: z.string().max(10000).optional(),
    assigneeId: objectIdSchema.nullable().optional(),
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    dueAt: isoDateSchema.nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(32)).max(20).optional(),
    checklist: z.array(checklistItemSchema).max(50).optional(),
    parentTaskId: objectIdSchema.nullable().optional(),
    confirmPastDueDate: z.boolean().optional(),
    confirmBeyondProjectDue: z.boolean().optional(),
  })
  .strict();

export const deleteTaskSchema = z
  .object({
    version: z.number().int().min(0).optional(),
  })
  .strict();

export const moveTaskSchema = z
  .object({
    status: z.enum(TASK_STATUSES),
    beforeId: objectIdSchema.nullable().optional().default(null),
    afterId: objectIdSchema.nullable().optional().default(null),
    version: z.number().int().min(0),
    boardVersion: z.number().int().min(0),
  })
  .strict();

export const listTasksQuerySchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    assigneeId: z.string().optional(), // ObjectId or 'unassigned'
    dueBefore: isoDateSchema.optional(),
    overdue: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === 'true')),
    sort: z
      .enum(['rank', 'dueAt', '-dueAt', 'createdAt', '-createdAt', 'priority', '-priority', 'updatedAt'])
      .optional()
      .default('rank'),
    includeSubtasks: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => v === 'true'),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).optional().default(25),
  })
  .strict();

export const boardQuerySchema = z
  .object({
    assigneeId: z.string().optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
  })
  .strict();

export const myTasksQuerySchema = z
  .object({
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    q: z.string().trim().max(120).optional(),
    dueBefore: isoDateSchema.optional(),
    tab: z.enum(['active', 'upcoming', 'overdue', 'completed', 'all']).optional().default('active'),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).optional().default(25),
  })
  .strict();
