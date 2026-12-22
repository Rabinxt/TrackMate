import type { CookieOptions, Request, RequestHandler, Response } from 'express';
import { resolveSession, type SessionConfig } from '../services/auth/authService.js';
import { AppError } from '../utils/appError.js';
import { readCookie } from '../utils/cookies.js';
import type { Actor } from '../types/express.js';

export interface AuthConfig extends SessionConfig {
  /** `__Host-tm_session` (Secure) in production, `tm_session` over plain http in dev/test. */
  cookieName: string;
  cookieSecure: boolean;
}

export function sessionCookieOptions(cfg: AuthConfig, expires?: Date): CookieOptions {
  return {
    httpOnly: true,
    secure: cfg.cookieSecure,
    sameSite: 'lax',
    path: '/',
    ...(expires ? { expires } : {}),
  };
}

export function setSessionCookie(
  res: Response,
  cfg: AuthConfig,
  token: string,
  expires: Date,
): void {
  res.cookie(cfg.cookieName, token, sessionCookieOptions(cfg, expires));
}

export function clearSessionCookie(res: Response, cfg: AuthConfig): void {
  res.clearCookie(cfg.cookieName, sessionCookieOptions(cfg));
}

export const sessionToken = (req: Request, cfg: AuthConfig) =>
  readCookie(req.headers.cookie, cfg.cookieName);

/** Requires a valid session; sets req.actor. Refreshes the rolling expiry when due. */
export function requireAuth(cfg: AuthConfig, now: () => Date): RequestHandler {
  return async (req, res, next) => {
    const token = sessionToken(req, cfg);
    const resolved = token ? await resolveSession(token, cfg, now()) : null;
    if (!token || !resolved) {
      if (token) clearSessionCookie(res, cfg);
      throw new AppError('UNAUTHENTICATED', 401, 'Please log in.');
    }
    if (resolved.refreshedUntil) setSessionCookie(res, cfg, token, resolved.refreshedUntil);
    req.actor = {
      userId: resolved.user._id,
      timezone: resolved.user.timezone,
      sessionId: resolved.sessionId,
    };
    next();
  };
}

/** Like requireAuth, but signed-out requests continue without an actor (public previews). */
export function optionalAuth(cfg: AuthConfig, now: () => Date): RequestHandler {
  return async (req, _res, next) => {
    const token = sessionToken(req, cfg);
    const resolved = token ? await resolveSession(token, cfg, now()) : null;
    if (resolved) {
      req.actor = {
        userId: resolved.user._id,
        timezone: resolved.user.timezone,
        sessionId: resolved.sessionId,
      };
    }
    next();
  };
}

export function actorOf(req: Request): Actor {
  if (!req.actor) throw new AppError('UNAUTHENTICATED', 401, 'Please log in.');
  return req.actor;
}
