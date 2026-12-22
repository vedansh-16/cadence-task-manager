import { z } from 'zod';
import { emailSchema, passwordSchema, timezoneSchema } from '../../../utils/constants.js';

export const registerSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(80, 'Name must be 80 characters or less'),
    email: emailSchema,
    password: passwordSchema,
    timezone: timezoneSchema.optional(),
  })
  .strict();

export const verifyEmailSchema = z
  .object({
    token: z.string().min(16, 'Invalid verification token').max(256),
  })
  .strict();

export const resendVerificationSchema = z
  .object({
    email: emailSchema,
  })
  .strict();

export const loginSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1, 'Password is required').max(256),
  })
  .strict();

export const forgotPasswordSchema = z
  .object({
    email: emailSchema,
  })
  .strict();

export const resetPasswordSchema = z
  .object({
    token: z.string().min(16, 'Invalid reset token').max(256),
    newPassword: passwordSchema,
  })
  .strict();

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    avatar: z
      .string()
      .trim()
      .url('Avatar must be a valid URL')
      .refine((v) => v.startsWith('https://') || v.startsWith('http://'), 'Avatar must use http(s)')
      .nullable()
      .optional(),
    timezone: timezoneSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });

export const googleLinkSchema = z
  .object({
    returnTo: z.string().max(200).optional(),
  })
  .strict();
