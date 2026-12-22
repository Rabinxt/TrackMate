import {
  ForgotPasswordSchema,
  LoginSchema,
  PASSWORD_MIN,
  PASSWORD_RESET_TTL_MINUTES,
  RegisterSchema,
  ResetPasswordSchema,
} from '@trackmate/shared';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input } from '@/components/ui/field';
import { brand } from '@/config/brand';
import { useLogin, useRegister } from '@/hooks/useAuth';
import { errorMessage, fieldErrors } from '@/lib/errors';
import { authApi } from '@/services/api/auth';

/** Where to go after signing in: an in-app path only (never another site). */
function safeFrom(state: unknown): string {
  const from = (state as { from?: unknown } | null)?.from;
  return typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : '/app';
}

/** Client-side check with the same shared schema the server uses; returns first error per field. */
function validate<T>(
  schema: {
    safeParse: (
      v: unknown,
    ) =>
      | { success: true; data: T }
      | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } };
  },
  value: unknown,
) {
  const res = schema.safeParse(value);
  if (res.success) return { data: res.data, errors: {} as Record<string, string> };
  const errors: Record<string, string> = {};
  for (const i of res.error.issues) errors[String(i.path[0])] ??= i.message;
  return { data: null, errors };
}

function AuthCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-sm space-y-6 py-8">
      <div className="space-y-1 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">{brand.tagline}</p>
      </div>
      <div className="rounded-md border bg-card p-6">{children}</div>
    </div>
  );
}

export function LoginPage() {
  const login = useLogin();
  const navigate = useNavigate();
  const location = useLocation();
  const from = safeFrom(location.state);
  const notice = (location.state as { notice?: unknown } | null)?.notice;
  const [errors, setErrors] = useState<Record<string, string>>({});

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const { data, errors } = validate(LoginSchema, {
      email: form.get('email'),
      password: form.get('password'),
    });
    setErrors(errors);
    if (!data) return;
    login.mutate(data, { onSuccess: () => navigate(from, { replace: true }) });
  };

  const err = { ...fieldErrors(login.error), ...errors };
  return (
    <AuthCard title="Log in">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {typeof notice === 'string' && (
          <p
            role="status"
            className="rounded-md bg-success/10 px-3 py-2 text-sm text-success-strong"
          >
            {notice}
          </p>
        )}
        <FormError message={Object.keys(errors).length ? null : errorMessage(login.error)} />
        <Field label="Email" htmlFor="email" error={err.email}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            aria-invalid={!!err.email}
          />
        </Field>
        <Field label="Password" htmlFor="password" error={err.password}>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            aria-invalid={!!err.password}
          />
        </Field>
        <Button type="submit" className="w-full" disabled={login.isPending}>
          {login.isPending ? 'Logging in…' : 'Log in'}
        </Button>
        <p className="text-center text-sm">
          <Link to="/forgot-password" className="text-primary underline-offset-4 hover:underline">
            Forgot password?
          </Link>
        </p>
      </form>
      <p className="mt-4 text-center text-sm text-muted-foreground">
        New here?{' '}
        <Link to="/register" className="font-medium text-primary hover:underline">
          Create an account
        </Link>
      </p>
    </AuthCard>
  );
}

export function RegisterPage() {
  const from = safeFrom(useLocation().state);
  const register = useRegister();
  const navigate = useNavigate();
  const [errors, setErrors] = useState<Record<string, string>>({});

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const { data, errors } = validate(RegisterSchema, {
      name: form.get('name'),
      username: form.get('username'),
      email: form.get('email'),
      password: form.get('password'),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    setErrors(errors);
    if (!data) return;
    register.mutate(data, { onSuccess: () => navigate(from, { replace: true }) });
  };

  const err = { ...fieldErrors(register.error), ...errors };
  const serverOnly = !Object.keys(fieldErrors(register.error)).length;
  return (
    <AuthCard title="Create your account">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <FormError message={serverOnly ? errorMessage(register.error) : null} />
        <Field label="Name" htmlFor="name" error={err.name}>
          <Input id="name" name="name" autoComplete="name" aria-invalid={!!err.name} />
        </Field>
        <Field label="Username" htmlFor="username" error={err.username}>
          <Input
            id="username"
            name="username"
            autoComplete="username"
            aria-invalid={!!err.username}
          />
        </Field>
        <Field label="Email" htmlFor="email" error={err.email}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            aria-invalid={!!err.email}
          />
        </Field>
        <Field label="Password (at least 10 characters)" htmlFor="password" error={err.password}>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            aria-invalid={!!err.password}
          />
        </Field>
        <p className="text-xs text-muted-foreground">
          Timezone: {Intl.DateTimeFormat().resolvedOptions().timeZone} (used to decide what is due
          “today”).
        </p>
        <Button type="submit" className="w-full" disabled={register.isPending}>
          {register.isPending ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
      <p className="mt-4 text-center text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link to="/login" className="font-medium text-primary hover:underline">
          Log in
        </Link>
      </p>
    </AuthCard>
  );
}

export function ForgotPasswordPage() {
  const [error, setError] = useState<string | null>(null);
  const send = useMutation({ mutationFn: (email: string) => authApi.forgotPassword(email) });

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const { data, errors } = validate(ForgotPasswordSchema, {
      email: new FormData(e.currentTarget).get('email'),
    });
    setError(errors.email ?? null);
    if (data) send.mutate(data.email);
  };

  return (
    <AuthCard title="Reset your password">
      {send.isSuccess ? (
        <div className="space-y-4 text-sm" role="status">
          <p>{send.data.message}</p>
          <p className="text-muted-foreground">
            The link works once and expires in {PASSWORD_RESET_TTL_MINUTES} minutes. Check your spam
            folder if it doesn't arrive.
          </p>
          <Button variant="outline" className="w-full" onClick={() => send.reset()}>
            Send another link
          </Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <p className="text-sm text-muted-foreground">
            Enter the email you signed up with and we'll send you a link to choose a new password.
          </p>
          <FormError message={error ? null : errorMessage(send.error)} />
          <Field label="Email" htmlFor="email" error={error ?? undefined}>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              aria-invalid={!!error}
            />
          </Field>
          <Button type="submit" className="w-full" disabled={send.isPending}>
            {send.isPending ? 'Sending…' : 'Send reset link'}
          </Button>
        </form>
      )}
      <p className="mt-4 text-center text-sm text-muted-foreground">
        <Link to="/login" className="font-medium text-primary hover:underline">
          Back to log in
        </Link>
      </p>
    </AuthCard>
  );
}

/**
 * The token arrives in the #fragment (never sent to a server, so never in access logs). It is
 * read once and removed from the address bar so it doesn't stay in history.
 */
export function ResetPasswordPage() {
  const location = useLocation();
  const navigate = useNavigate();
  // From the fragment when there is one (also when a link is pasted into this tab), else from
  // history state, where it moves when the address bar is cleaned (so a reload still works).
  const fromState = (location.state as { resetToken?: unknown } | null)?.resetToken;
  const token = location.hash
    ? location.hash.replace(/^#/, '')
    : typeof fromState === 'string'
      ? fromState
      : '';
  const [errors, setErrors] = useState<Record<string, string>>({});
  const reset = useMutation({ mutationFn: authApi.resetPassword });

  useEffect(() => {
    if (location.hash)
      navigate(location.pathname, {
        replace: true,
        state: { resetToken: location.hash.replace(/^#/, '') },
      });
  }, [location.hash, location.pathname, navigate]);

  const tokenOk = ResetPasswordSchema.shape.token.safeParse(token).success;
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const password = form.get('password');
    const { data, errors } = validate(ResetPasswordSchema, { token, password });
    if (!errors.password && password !== form.get('confirm'))
      errors.confirm = "The passwords don't match";
    setErrors(errors);
    if (!data || errors.confirm) return;
    reset.mutate(data, {
      onSuccess: () =>
        navigate('/login', {
          replace: true,
          state: { notice: 'Your password was changed. Log in with the new one.' },
        }),
    });
  };

  const err = { ...fieldErrors(reset.error), ...errors };
  return (
    <AuthCard title="Choose a new password">
      {!tokenOk ? (
        <div className="space-y-4 text-sm">
          <FormError message="This reset link is incomplete. Open the link from the email again, or ask for a new one." />
          <Button asChild className="w-full">
            <Link to="/forgot-password">Ask for a new link</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <FormError message={Object.keys(errors).length ? null : errorMessage(reset.error)} />
          {reset.error != null && (
            <p className="text-sm">
              <Link to="/forgot-password" className="font-medium text-primary underline">
                Ask for a new link
              </Link>
            </p>
          )}
          <Field
            label={`New password (at least ${PASSWORD_MIN} characters)`}
            htmlFor="password"
            error={err.password}
          >
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="new-password"
              aria-invalid={!!err.password}
            />
          </Field>
          <Field label="Confirm new password" htmlFor="confirm" error={err.confirm}>
            <Input
              id="confirm"
              name="confirm"
              type="password"
              autoComplete="new-password"
              aria-invalid={!!err.confirm}
            />
          </Field>
          <p className="text-xs text-muted-foreground">
            Changing it signs you out on every device.
          </p>
          <Button type="submit" className="w-full" disabled={reset.isPending}>
            {reset.isPending ? 'Saving…' : 'Set new password'}
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
