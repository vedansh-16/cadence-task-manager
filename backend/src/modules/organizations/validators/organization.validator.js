import { z } from 'zod';
import { emailSchema, INVITE_ROLES, INVITE_STATUSES, objectIdSchema, timezoneSchema } from '../../../utils/constants.js';

export const createOrgSchema = z
  .object({
    name: z.string().trim().min(1, 'Workspace name is required').max(100),
    description: z.string().trim().max(500).optional().default(''),
    timezone: timezoneSchema.optional().default('UTC'),
  })
  .strict();

export const updateOrgSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(500).optional(),
    timezone: timezoneSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });

export const deleteOrgSchema = z
  .object({
    confirmName: z.string().trim().min(1, 'Please confirm the workspace name'),
  })
  .strict();

export const transferOwnershipSchema = z
  .object({
    targetUserId: objectIdSchema,
  })
  .strict();

export const updateMemberRoleSchema = z
  .object({
    role: z.enum(['admin', 'member']),
  })
  .strict();

export const createInvitationSchema = z
  .object({
    email: emailSchema,
    role: z.enum(INVITE_ROLES).default('member'),
  })
  .strict();

export const invitationTokenSchema = z
  .object({
    token: z.string().min(16, 'Invalid invitation token').max(256),
  })
  .strict();

export const listInvitationsQuerySchema = z
  .object({
    status: z.enum(INVITE_STATUSES).optional(),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).optional().default(25),
  })
  .strict();

export const listOrgsQuerySchema = z
  .object({
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).optional().default(25),
  })
  .strict();

export const listMembersQuerySchema = z
  .object({
    search: z.string().trim().max(100).optional(),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).optional().default(50),
  })
  .strict();
