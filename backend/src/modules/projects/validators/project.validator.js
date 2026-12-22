import { z } from 'zod';
import {
  isoDateSchema,
  objectIdSchema,
  PROJECT_ROLES,
  PROJECT_STATUSES,
  TASK_PRIORITIES,
} from '../../../utils/constants.js';

export const createProjectSchema = z
  .object({
    name: z.string().trim().min(1, 'Project name is required').max(120),
    description: z.string().trim().max(2000).optional().default(''),
    priority: z.enum(TASK_PRIORITIES).optional().default('medium'),
    status: z.enum(['active', 'on_hold', 'completed']).optional().default('active'),
    dueAt: isoDateSchema.nullable().optional(),
    managerId: objectIdSchema.optional(),
  })
  .strict();

export const updateProjectSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(2000).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    status: z.enum(['active', 'on_hold', 'completed']).optional(),
    dueAt: isoDateSchema.nullable().optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, { message: 'At least one field must be provided' });

export const deleteProjectSchema = z
  .object({
    confirmName: z.string().trim().min(1, 'Please confirm the project name'),
  })
  .strict();

export const addProjectMemberSchema = z
  .object({
    userId: objectIdSchema,
    role: z.enum(PROJECT_ROLES).optional().default('member'),
  })
  .strict();

export const updateProjectMemberRoleSchema = z
  .object({
    role: z.enum(PROJECT_ROLES),
  })
  .strict();

export const listProjectsQuerySchema = z
  .object({
    status: z.enum(PROJECT_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    search: z.string().trim().max(120).optional(),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).optional().default(25),
  })
  .strict();

export const listProjectMembersQuerySchema = z
  .object({
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).optional().default(50),
  })
  .strict();
