import * as authService from '../services/auth.service.js';
import { sendSuccess, asyncHandler } from '../../../utils/errors.js';
import { env } from '../../../config/env.js';
import {
  REFRESH_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  getRefreshCookieOptions,
  getCsrfCookieOptions,
} from '../../../middleware/csrf.js';

function setAuthCookies(res, rawRefreshToken, csrfToken) {
  res.cookie(REFRESH_COOKIE_NAME, rawRefreshToken, getRefreshCookieOptions());
  res.cookie(CSRF_COOKIE_NAME, csrfToken, getCsrfCookieOptions());
}

function clearAuthCookies(res) {
  res.clearCookie(REFRESH_COOKIE_NAME, { ...getRefreshCookieOptions(), maxAge: undefined });
  res.clearCookie(CSRF_COOKIE_NAME, { ...getCsrfCookieOptions(), maxAge: undefined });
}

export const register = asyncHandler(async (req, res) => {
  const result = await authService.registerUser(req.body);
  return sendSuccess(res, result, 201);
});

export const verifyEmail = asyncHandler(async (req, res) => {
  const result = await authService.verifyEmailToken(req.body.token);
  return sendSuccess(res, result, 200);
});

export const resendVerification = asyncHandler(async (req, res) => {
  const result = await authService.resendVerification(req.body.email);
  return sendSuccess(res, result, 202);
});

export const login = asyncHandler(async (req, res) => {
  const { user, accessToken, rawRefreshToken, csrfToken } = await authService.loginWithPassword(
    req.body
  );
  setAuthCookies(res, rawRefreshToken, csrfToken);
  return sendSuccess(res, { user, accessToken, csrfToken }, 200);
});

export const refresh = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
  const { user, accessToken, rawRefreshToken, csrfToken } =
    await authService.rotateRefreshToken(rawToken);
  setAuthCookies(res, rawRefreshToken, csrfToken);
  return sendSuccess(res, { user, accessToken, csrfToken }, 200);
});

export const logout = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
  await authService.logoutSession(rawToken);
  clearAuthCookies(res);
  return res.status(204).send();
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const result = await authService.requestPasswordReset(req.body.email);
  return sendSuccess(res, result, 202);
});

export const resetPassword = asyncHandler(async (req, res) => {
  await authService.resetPassword(req.body);
  clearAuthCookies(res);
  return res.status(204).send();
});

export const getMe = asyncHandler(async (req, res) => {
  const user = await authService.getUserProfile(req.user._id);
  return sendSuccess(res, { user }, 200);
});

export const updateMe = asyncHandler(async (req, res) => {
  const user = await authService.updateUserProfile(req.user._id, req.body);
  return sendSuccess(res, { user }, 200);
});

export const googleRedirect = asyncHandler(async (req, res) => {
  const returnTo = typeof req.query.returnTo === 'string' ? req.query.returnTo : '/workspaces';
  const authUrl = await authService.buildGoogleAuthUrl({ returnTo });
  return res.redirect(302, authUrl);
});

export const googleCallback = asyncHandler(async (req, res) => {
  try {
    const { code, state } = req.query;
    const result = await authService.handleGoogleCallback({
      code: typeof code === 'string' ? code : '',
      state: typeof state === 'string' ? state : '',
    });
    setAuthCookies(res, result.rawRefreshToken, result.csrfToken);
    const sep = result.returnTo.includes('?') ? '&' : '?';
    const dest = result.linked
      ? `${env.APP_ORIGIN}${result.returnTo}${sep}google=linked`
      : `${env.APP_ORIGIN}${result.returnTo}`;
    return res.redirect(302, dest);
  } catch (err) {
    const code = encodeURIComponent(err.code || 'OAUTH_FAILED');
    return res.redirect(302, `${env.APP_ORIGIN}/login?error=${code}`);
  }
});

export const googleLink = asyncHandler(async (req, res) => {
  const authUrl = await authService.buildGoogleAuthUrl({
    returnTo: req.body?.returnTo || '/settings/profile',
    linkUserId: req.user._id,
  });
  return sendSuccess(res, { authorizationUrl: authUrl }, 200);
});
