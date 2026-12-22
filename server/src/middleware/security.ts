import type { RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { AppError } from '../utils/appError.js';
import { bodyStringField } from '../utils/request.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence in depth (ARCHITECTURE §6), on top of SameSite=Lax cookies:
 * state-changing requests must come from our origin and carry `X-Requested-With: trackmate`
 * (a header cross-site forms cannot set without a CORS preflight we never allow).
 */
export function csrfProtection(appOrigin: string): RequestHandler {
  const expected = new URL(appOrigin).origin;
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    if (req.get('x-requested-with') !== 'trackmate') {
      return next(new AppError('CSRF_REJECTED', 403, 'Request rejected.'));
    }
    const origin = req.get('origin') ?? originOf(req.get('referer'));
    if (origin !== expected) return next(new AppError('CSRF_REJECTED', 403, 'Request rejected.'));
    next();
  };
}

function originOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}

export interface LimitConfig {
  windowMs: number;
  limit: number;
}

export interface RateLimits {
  global: LimitConfig;
  login: LimitConfig;
  register: LimitConfig;
  /** Invitation preview/accept/decline (Phase 9): slows down token guessing. */
  invitations: LimitConfig;
  /** Forgot/reset password (Phase 10). */
  passwordReset: LimitConfig;
}

export const DEFAULT_RATE_LIMITS: RateLimits = {
  global: { windowMs: 60_000, limit: 300 },
  login: { windowMs: 15 * 60_000, limit: 10 },
  register: { windowMs: 60 * 60_000, limit: 5 },
  invitations: { windowMs: 15 * 60_000, limit: 30 },
  passwordReset: { windowMs: 60 * 60_000, limit: 5 },
};

function limiter(
  cfg: LimitConfig,
  message: string,
  key?: (req: Parameters<RequestHandler>[0]) => string,
): RequestHandler {
  return rateLimit({
    windowMs: cfg.windowMs,
    limit: cfg.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...(key ? { keyGenerator: key } : {}),
    handler: (_req, _res, next, options) =>
      next(
        Object.assign(new AppError('RATE_LIMITED', 429, message), {
          retryAfterSeconds: Math.ceil(options.windowMs / 1000),
        }),
      ),
  });
}

const ip = (req: Parameters<RequestHandler>[0]) => ipKeyGenerator(req.ip ?? 'unknown');

export const globalLimiter = (cfg: LimitConfig) =>
  limiter(cfg, 'Too many requests. Please slow down.');

/** Per IP + email, so one attacker can't lock out a user from elsewhere and vice versa. */
export const loginLimiter = (cfg: LimitConfig) =>
  limiter(cfg, 'Too many login attempts. Please wait a few minutes and try again.', (req) => {
    const email = (bodyStringField(req, 'email') ?? '').trim().toLowerCase();
    return `${ip(req)}|${email}`;
  });

/** Per IP + email, so nobody can flood one inbox or one network's budget. */
export const forgotPasswordLimiter = (cfg: LimitConfig) =>
  limiter(cfg, 'Too many reset requests. Please wait a while and try again.', (req) => {
    const email = (bodyStringField(req, 'email') ?? '').trim().toLowerCase();
    return `${ip(req)}|${email}`;
  });

/** Per signed-in user: slows down guessing the current password with a stolen session. */
export const changePasswordLimiter = (cfg: LimitConfig) =>
  limiter(cfg, 'Too many attempts. Please wait a few minutes and try again.', (req) =>
    req.actor ? `user|${req.actor.userId.toString()}` : ip(req),
  );

/** Per IP: slows down guessing reset tokens. */
export const resetPasswordLimiter = (cfg: LimitConfig) =>
  limiter(cfg, 'Too many attempts. Please wait a while and try again.', ip);

/** Per IP, shared by every invitation preview/accept/decline route. */
export const invitationLimiter = (cfg: LimitConfig) =>
  limiter(cfg, 'Too many invitation requests from this network. Please wait a few minutes.', ip);

export const registerLimiter = (cfg: LimitConfig) =>
  limiter(cfg, 'Too many sign-ups from this network. Please try again later.', ip);
