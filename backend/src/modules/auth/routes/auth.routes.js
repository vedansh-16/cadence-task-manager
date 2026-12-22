import { Router } from 'express';
import * as authController from '../controllers/auth.controller.js';
import { validate } from '../../../middleware/validate.js';
import { requireAuth, requireRecentAuth } from '../../../middleware/auth.js';
import { verifyCsrfAndOrigin } from '../../../middleware/csrf.js';
import { authLimiter, passwordResetLimiter } from '../../../middleware/rateLimits.js';
import {
  registerSchema,
  verifyEmailSchema,
  resendVerificationSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  updateProfileSchema,
  googleLinkSchema,
} from '../validators/auth.validator.js';

export const authRouter = Router();
export const userRouter = Router();

authRouter.post('/register', authLimiter, validate({ body: registerSchema }), authController.register);
authRouter.post('/verify', authLimiter, validate({ body: verifyEmailSchema }), authController.verifyEmail);
authRouter.post(
  '/resend',
  passwordResetLimiter,
  validate({ body: resendVerificationSchema }),
  authController.resendVerification
);
authRouter.post('/login', authLimiter, validate({ body: loginSchema }), authController.login);

authRouter.get('/google', authLimiter, authController.googleRedirect);
authRouter.get('/google/callback', authLimiter, authController.googleCallback);
authRouter.post(
  '/google/link',
  requireAuth,
  requireRecentAuth,
  validate({ body: googleLinkSchema }),
  authController.googleLink
);

authRouter.post('/refresh', verifyCsrfAndOrigin, authController.refresh);
authRouter.post('/logout', verifyCsrfAndOrigin, authController.logout);

authRouter.post(
  '/forgot',
  passwordResetLimiter,
  validate({ body: forgotPasswordSchema }),
  authController.forgotPassword
);
authRouter.post(
  '/reset',
  passwordResetLimiter,
  validate({ body: resetPasswordSchema }),
  authController.resetPassword
);

userRouter.get('/me', requireAuth, authController.getMe);
userRouter.patch('/me', requireAuth, validate({ body: updateProfileSchema }), authController.updateMe);
