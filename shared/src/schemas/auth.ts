import { z } from 'zod';
import { TimeZoneSchema } from './common.js';

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('Enter a valid email address'));
export const UsernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,30}$/, '3-30 characters: letters, numbers and underscores');
export const PasswordSchema = z
  .string()
  .min(PASSWORD_MIN, `At least ${PASSWORD_MIN} characters`)
  .max(PASSWORD_MAX, `At most ${PASSWORD_MAX} characters`);

export const RegisterSchema = z
  .object({
    name: z.string().trim().min(1, 'Required').max(80),
    username: UsernameSchema,
    email: EmailSchema,
    password: PasswordSchema,
    timezone: TimeZoneSchema,
  })
  .strict();
export type RegisterInput = z.infer<typeof RegisterSchema>;

export const LoginSchema = z
  .object({
    email: EmailSchema,
    // Login does not enforce the length policy (generic error either way).
    password: z.string().min(1, 'Required').max(PASSWORD_MAX),
  })
  .strict();
export type LoginInput = z.infer<typeof LoginSchema>;

export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export const PreferencesSchema = z.object({
  theme: z.enum(THEMES),
  /** 1 = Monday, 7 = Sunday. */
  weekStartsOn: z.union([z.literal(1), z.literal(7)]),
});

export const UpdateMeSchema = z
  .object({
    name: z.string().trim().min(1, 'Required').max(80).optional(),
    timezone: TimeZoneSchema.optional(),
    preferences: PreferencesSchema.partial().strict().optional(),
  })
  .strict();
export type UpdateMeInput = z.infer<typeof UpdateMeSchema>;

export const ChangePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Required').max(PASSWORD_MAX),
    newPassword: PasswordSchema,
  })
  .strict();

/** Reset links last this long (Phase 10). */
export const PASSWORD_RESET_TTL_MINUTES = 60;

export const ForgotPasswordSchema = z.object({ email: EmailSchema }).strict();
export type ForgotPasswordInput = z.infer<typeof ForgotPasswordSchema>;

export const ResetPasswordSchema = z
  .object({
    /** 32 random bytes, base64url (from the link's #fragment, never sent in a URL). */
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'This reset link is not valid'),
    password: PasswordSchema,
  })
  .strict();
export type ResetPasswordInput = z.infer<typeof ResetPasswordSchema>;

export const UserSchema = z.object({
  id: z.string(),
  name: z.string(),
  username: z.string(),
  email: z.string(),
  timezone: z.string(),
  preferences: PreferencesSchema.default({ theme: 'system', weekStartsOn: 1 }),
  createdAt: z.string(),
});
export type User = z.infer<typeof UserSchema>;
