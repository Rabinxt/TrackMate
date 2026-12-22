import { LoginSchema, RegisterSchema } from '@trackmate/shared';
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input } from '@/components/ui/field';
import { brand } from '@/config/brand';
import { useLogin, useRegister } from '@/hooks/useAuth';

/** Where to go after signing in: an in-app path only (never another site). */
function safeFrom(state: unknown): string {
  const from = (state as { from?: unknown } | null)?.from;
  return typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : '/app';
}
import { errorMessage, fieldErrors } from '@/lib/errors';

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
  const from = safeFrom(useLocation().state);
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
