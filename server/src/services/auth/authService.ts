/**
 * Accounts and DB-backed sessions (ARCHITECTURE §6, decision Q2).
 * The cookie holds a random 256-bit token; only its SHA-256 hash is stored.
 */
import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import type { Types } from 'mongoose';
import { PASSWORD_RESET_TTL_MINUTES, type LoginInput, type RegisterInput } from '@trackmate/shared';
import { AuthToken, Session, User, type UserDoc } from '../../models/index.js';
import type { Mailer } from '../mail/mailer.js';
import { AppError } from '../../utils/appError.js';

/** A real argon2id hash of a random string: verifying against it equalises timing for unknown emails. */
let dummyHash: Promise<string> | undefined;
const getDummyHash = () =>
  (dummyHash ??= argon2.hash(randomBytes(16).toString('hex'), { type: argon2.argon2id }));

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export interface SessionConfig {
  ttlDays: number;
  /** Rolling expiry: refresh lastUsedAt/expiresAt at most this often. */
  touchIntervalMs: number;
}

const DUPLICATE_KEY = 11000;

export async function register(input: RegisterInput): Promise<UserDoc> {
  const [emailTaken, usernameTaken] = await Promise.all([
    User.exists({ email: input.email }),
    User.exists({ username: input.username }),
  ]);
  if (emailTaken)
    throw new AppError('EMAIL_TAKEN', 409, 'An account with this email already exists.', {
      email: ['Already registered'],
    });
  if (usernameTaken)
    throw new AppError('USERNAME_TAKEN', 409, 'This username is taken.', {
      username: ['Already taken'],
    });
  const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
  try {
    const user = await User.create({
      name: input.name,
      username: input.username,
      email: input.email,
      passwordHash,
      timezone: input.timezone,
    });
    return user.toObject() as UserDoc;
  } catch (err) {
    // Lost a race with a concurrent registration.
    if ((err as { code?: number }).code === DUPLICATE_KEY) {
      throw new AppError('CONFLICT', 409, 'An account with these details already exists.');
    }
    throw err;
  }
}

/** Same response and similar timing whether the email exists or not (no account enumeration). */
export async function verifyCredentials(input: LoginInput): Promise<UserDoc> {
  const user = await User.findOne({ email: input.email }).select('+passwordHash').lean<UserDoc>();
  const ok = user
    ? await argon2.verify(user.passwordHash, input.password)
    : (await argon2.verify(await getDummyHash(), input.password), false);
  if (!user || !ok) throw new AppError('UNAUTHENTICATED', 401, 'Email or password is incorrect.');
  return user;
}

export async function createSession(
  userId: Types.ObjectId,
  userAgent: string | undefined,
  cfg: SessionConfig,
  now = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + cfg.ttlDays * 86_400_000);
  await Session.create({
    tokenHash: hashToken(token),
    userId,
    lastUsedAt: now,
    expiresAt,
    userAgent: (userAgent ?? '').slice(0, 256),
  });
  return { token, expiresAt };
}

export interface ResolvedSession {
  sessionId: Types.ObjectId;
  user: UserDoc;
  /** New expiry if the session was refreshed (cookie should be re-sent). */
  refreshedUntil?: Date;
}

export async function resolveSession(
  token: string,
  cfg: SessionConfig,
  now = new Date(),
): Promise<ResolvedSession | null> {
  // One round trip for the session and its user (this runs on every signed-in request).
  const [row] = await Session.aggregate<{ _id: Types.ObjectId; lastUsedAt: Date; user: UserDoc[] }>(
    [
      { $match: { tokenHash: hashToken(token), expiresAt: { $gt: now } } },
      { $limit: 1 },
      {
        $lookup: {
          from: User.collection.name,
          localField: 'userId',
          foreignField: '_id',
          pipeline: [{ $project: { passwordHash: 0 } }],
          as: 'user',
        },
      },
      { $project: { lastUsedAt: 1, user: 1 } },
    ],
  );
  const user = row?.user[0];
  if (!row || !user) return null;
  const session = row;
  let refreshedUntil: Date | undefined;
  if (now.getTime() - session.lastUsedAt.getTime() > cfg.touchIntervalMs) {
    refreshedUntil = new Date(now.getTime() + cfg.ttlDays * 86_400_000);
    await Session.updateOne({ _id: session._id }, { lastUsedAt: now, expiresAt: refreshedUntil });
  }
  return { sessionId: session._id, user, refreshedUntil };
}

export async function revokeSession(token: string): Promise<void> {
  await Session.deleteOne({ tokenHash: hashToken(token) });
}

/**
 * Changes the password after checking the current one, and signs out every other session (a
 * changed password should lock out anyone else holding an old session).
 */
export async function changePassword(
  userId: Types.ObjectId,
  keepSessionId: Types.ObjectId,
  input: { currentPassword: string; newPassword: string },
): Promise<number> {
  const user = await User.findById(userId).select('+passwordHash').lean<UserDoc>();
  if (!user || !(await argon2.verify(user.passwordHash, input.currentPassword))) {
    throw new AppError('VALIDATION_ERROR', 400, 'Your current password is incorrect.', {
      currentPassword: ['Incorrect password'],
    });
  }
  const passwordHash = await argon2.hash(input.newPassword, { type: argon2.argon2id });
  await User.updateOne({ _id: userId }, { $set: { passwordHash } });
  const res = await Session.deleteMany({ userId, _id: { $ne: keepSessionId } });
  return res.deletedCount;
}

export async function revokeAllSessions(userId: Types.ObjectId): Promise<number> {
  const res = await Session.deleteMany({ userId });
  return res.deletedCount;
}

/**
 * Starts a password reset (Phase 10). Callers answer the same way whether or not the email has an
 * account, and run this in the background so timing doesn't tell either. Earlier unused links for
 * the account stop working. The token travels in the link's #fragment, which browsers never send
 * to a server, so it can't appear in access logs.
 */
export async function requestPasswordReset(
  email: string,
  deps: { mailer: Mailer; appOrigin: string; now: Date },
): Promise<void> {
  const user = await User.findOne({ email }).lean<UserDoc>();
  if (!user) return;
  const token = randomBytes(32).toString('base64url');
  await AuthToken.deleteMany({ userId: user._id, purpose: 'password_reset', usedAt: null });
  await AuthToken.create({
    userId: user._id,
    purpose: 'password_reset',
    tokenHash: hashToken(token),
    expiresAt: new Date(deps.now.getTime() + PASSWORD_RESET_TTL_MINUTES * 60_000),
  });
  await deps.mailer.send({
    to: user.email,
    subject: 'Reset your TrackMate password',
    text: [
      `Hi ${user.name},`,
      '',
      'Someone (hopefully you) asked to reset your TrackMate password. Open this link to choose a new one:',
      '',
      `${deps.appOrigin}/reset-password#${token}`,
      '',
      `The link works once and expires in ${PASSWORD_RESET_TTL_MINUTES} minutes. If you didn't ask for this, ignore this email: your password stays the same.`,
    ].join('\n'),
  });
}

/**
 * Finishes a reset: the token is claimed atomically (single use), the password replaced and every
 * session signed out. Unknown, used and expired tokens get the same answer.
 */
export async function resetPassword(
  input: { token: string; password: string },
  now: Date,
): Promise<Types.ObjectId> {
  const claimed = await AuthToken.findOneAndUpdate(
    {
      tokenHash: hashToken(input.token),
      purpose: 'password_reset',
      usedAt: null,
      expiresAt: { $gt: now },
    },
    { $set: { usedAt: now } },
  ).lean();
  if (!claimed)
    throw new AppError(
      'RESET_TOKEN_INVALID',
      400,
      'This reset link is invalid, already used or expired. Ask for a new one.',
    );
  const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
  const updated = await User.updateOne({ _id: claimed.userId }, { $set: { passwordHash } });
  if (!updated.matchedCount)
    throw new AppError('RESET_TOKEN_INVALID', 400, 'This reset link is no longer valid.');
  await Promise.all([
    Session.deleteMany({ userId: claimed.userId }),
    AuthToken.deleteMany({ userId: claimed.userId, purpose: 'password_reset', usedAt: null }),
  ]);
  return claimed.userId;
}
