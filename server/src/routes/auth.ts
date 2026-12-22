import { Router } from 'express';
import {
  ChangePasswordSchema,
  ForgotPasswordSchema,
  LoginSchema,
  ResetPasswordSchema,
  RegisterSchema,
  UpdateMeSchema,
} from '@trackmate/shared';
import { User, type UserDoc } from '../models/index.js';
import {
  actorOf,
  clearSessionCookie,
  requireAuth,
  sessionToken,
  setSessionCookie,
  type AuthConfig,
} from '../middleware/auth.js';
import {
  changePasswordLimiter,
  forgotPasswordLimiter,
  loginLimiter,
  registerLimiter,
  resetPasswordLimiter,
  type RateLimits,
} from '../middleware/security.js';
import type { Mailer } from '../services/mail/mailer.js';
import {
  createSession,
  register,
  requestPasswordReset,
  resetPassword,
  changePassword,
  revokeAllSessions,
  revokeSession,
  verifyCredentials,
} from '../services/auth/authService.js';
import { logActivity } from '../services/tracker/activity.js';
import { getToday } from '../services/tracker/todayService.js';
import { AppError } from '../utils/appError.js';
import { toUserDto } from '../utils/dto.js';
import { validated } from '../utils/request.js';

export interface RouteDeps {
  auth: AuthConfig;
  limits: RateLimits;
  now: () => Date;
}

export interface AuthRouteDeps extends RouteDeps {
  mailer: Mailer;
  appOrigin: string;
}

export function authRouter(deps: AuthRouteDeps): Router {
  const r = Router();
  const auth = requireAuth(deps.auth, deps.now);

  // Same answer whether or not the account exists; the work runs after the response.
  r.post(
    '/password/forgot',
    forgotPasswordLimiter(deps.limits.passwordReset),
    validated({ body: ForgotPasswordSchema }, ({ body }, req, res) => {
      if ('disabled' in deps.mailer)
        throw new AppError(
          'SERVICE_UNAVAILABLE',
          503,
          "Password reset by email isn't set up on this server yet. Contact the person who runs it.",
        );
      requestPasswordReset(body.email, {
        mailer: deps.mailer,
        appOrigin: deps.appOrigin,
        now: deps.now(),
      }).catch((err: unknown) => req.log.error({ err }, 'password reset email failed'));
      res.status(202).json({
        data: { message: 'If an account uses that email, we sent a link to reset the password.' },
      });
    }),
  );

  r.post(
    '/password/reset',
    resetPasswordLimiter(deps.limits.passwordReset),
    validated({ body: ResetPasswordSchema }, async ({ body }, _req, res) => {
      const userId = await resetPassword(body, deps.now());
      await logActivity({
        userId,
        trackerId: null,
        action: 'password.reset',
        description: 'Reset password by email link; signed out every session',
        audit: true,
      });
      res.status(204).end();
    }),
  );

  r.post(
    '/register',
    registerLimiter(deps.limits.register),
    validated({ body: RegisterSchema }, async ({ body }, req, res) => {
      const user = await register(body);
      const { token, expiresAt } = await createSession(
        user._id,
        req.get('user-agent'),
        deps.auth,
        deps.now(),
      );
      setSessionCookie(res, deps.auth, token, expiresAt);
      res.status(201).json({ data: toUserDto(user) });
    }),
  );

  r.post(
    '/login',
    loginLimiter(deps.limits.login),
    validated({ body: LoginSchema }, async ({ body }, req, res) => {
      const user = await verifyCredentials(body);
      const { token, expiresAt } = await createSession(
        user._id,
        req.get('user-agent'),
        deps.auth,
        deps.now(),
      );
      setSessionCookie(res, deps.auth, token, expiresAt);
      res.json({ data: toUserDto(user) });
    }),
  );

  // Logout works even with an expired session: it just clears what is there.
  r.post(
    '/logout',
    validated({}, async (_input, req, res) => {
      const token = sessionToken(req, deps.auth);
      if (token) await revokeSession(token);
      clearSessionCookie(res, deps.auth);
      res.status(204).end();
    }),
  );

  r.post(
    '/logout-all',
    auth,
    validated({}, async (_input, req, res) => {
      const actor = actorOf(req);
      const count = await revokeAllSessions(actor.userId);
      await logActivity({
        userId: actor.userId,
        trackerId: null,
        action: 'session.revoked_all',
        description: `Logged out of ${count} session(s)`,
        audit: true,
      });
      clearSessionCookie(res, deps.auth);
      res.status(204).end();
    }),
  );

  r.get(
    '/me',
    auth,
    validated({}, async (_input, req, res) => {
      const user = await User.findById(actorOf(req).userId).lean<UserDoc>();
      res.set('Cache-Control', 'no-store').json({ data: toUserDto(user!) });
    }),
  );

  return r;
}

export function meRouter(deps: RouteDeps): Router {
  const r = Router();
  r.use(requireAuth(deps.auth, deps.now));

  r.get(
    '/today',
    validated({}, async (_input, req, res) => {
      res.set('Cache-Control', 'no-store').json({ data: await getToday(actorOf(req), deps.now()) });
    }),
  );

  return r;
}

export function usersRouter(deps: RouteDeps): Router {
  const r = Router();
  r.use(requireAuth(deps.auth, deps.now));

  r.patch(
    '/me',
    validated({ body: UpdateMeSchema }, async ({ body }, req, res) => {
      // Dot paths, so a partial `preferences` doesn't replace the others.
      const set: Record<string, unknown> = {};
      if (body.name !== undefined) set.name = body.name;
      if (body.timezone !== undefined) set.timezone = body.timezone;
      for (const [k, v] of Object.entries(body.preferences ?? {})) set[`preferences.${k}`] = v;
      const user = await User.findByIdAndUpdate(
        actorOf(req).userId,
        { $set: set },
        { new: true },
      ).lean<UserDoc>();
      res.json({ data: toUserDto(user!) });
    }),
  );

  r.post(
    '/me/password',
    changePasswordLimiter(deps.limits.login),
    validated({ body: ChangePasswordSchema }, async ({ body }, req, res) => {
      const actor = actorOf(req);
      const signedOut = await changePassword(actor.userId, actor.sessionId, body);
      await logActivity({
        userId: actor.userId,
        trackerId: null,
        action: 'password.changed',
        description: `Changed password; signed out ${signedOut} other session(s)`,
        audit: true,
      });
      res.json({ data: { signedOut } });
    }),
  );

  return r;
}
