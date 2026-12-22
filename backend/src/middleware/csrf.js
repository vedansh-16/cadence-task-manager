import { env } from '../config/env.js';
import { Errors } from '../utils/errors.js';
import { timingSafeEqualStr } from '../utils/tokens.js';

export const REFRESH_COOKIE_NAME = 'cadence_refresh';
export const CSRF_COOKIE_NAME = 'cadence_csrf';

export function getRefreshCookieOptions() {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAMESITE,
    path: '/api/v1/auth',
    maxAge: env.REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000,
  };
}

export function getCsrfCookieOptions() {
  return {
    httpOnly: false,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAMESITE,
    path: '/',
    maxAge: env.REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000,
  };
}

/**
 * Protects cookie-authenticated state-changing auth routes (/auth/refresh, /auth/logout)
 * using Origin verification + double-submit CSRF token header when present or in cross-site mode.
 */
export function verifyCsrfAndOrigin(req, _res, next) {
  const origin = req.get('origin');
  const referer = req.get('referer');

  if (origin) {
    if (!env.ALLOWED_ORIGINS.includes(origin)) {
      return next(Errors.forbidden('Cross-origin request rejected', 'CSRF_ORIGIN_MISMATCH'));
    }
  } else if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      if (!env.ALLOWED_ORIGINS.includes(refOrigin)) {
        return next(Errors.forbidden('Cross-origin request rejected', 'CSRF_ORIGIN_MISMATCH'));
      }
    } catch {
      return next(Errors.forbidden('Invalid referer header', 'CSRF_INVALID_REFERER'));
    }
  } else if (env.IS_PROD && env.COOKIE_SAMESITE === 'none') {
    return next(Errors.forbidden('Origin header required', 'CSRF_ORIGIN_MISSING'));
  }

  const csrfCookie = req.cookies?.[CSRF_COOKIE_NAME];
  const csrfHeader = req.get('x-csrf-token');

  // Enforce double-submit CSRF token whenever cross-site cookies are used or cookie is set
  if (env.COOKIE_SAMESITE === 'none' || (csrfCookie && !env.IS_TEST)) {
    if (!csrfCookie || !csrfHeader || !timingSafeEqualStr(csrfCookie, csrfHeader)) {
      return next(Errors.forbidden('Invalid or missing CSRF token', 'CSRF_TOKEN_INVALID'));
    }
  } else if (csrfCookie && csrfHeader && !timingSafeEqualStr(csrfCookie, csrfHeader)) {
    return next(Errors.forbidden('Invalid CSRF token', 'CSRF_TOKEN_INVALID'));
  }

  return next();
}
