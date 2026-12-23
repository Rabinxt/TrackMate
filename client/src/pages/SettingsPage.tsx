/** Settings (Phase 6): profile, preferences, security and AI usage. Each tab is a route. */
import type { Theme } from '@trackmate/shared';
import { useState, type FormEvent } from 'react';
import { Navigate, Outlet, useNavigate } from 'react-router';
import { setTheme } from '@/app/theme';
import { ProgressBar } from '@/components/trackers/ProgressBar';
import { Button } from '@/components/ui/button';
import { useConfirm, useToast } from '@/components/ui/feedback';
import { Field, FormError, Input, Select } from '@/components/ui/field';
import { Card, PageHeader, Skeleton, TabNav } from '@/components/ui/primitives';
import { useChangePassword, useLogoutAll, useMe, useUpdateMe } from '@/hooks/useAuth';
import { errorMessage, fieldErrors } from '@/lib/errors';
import { useAiUsage } from '@/components/ai/AiLimitNotice';
import { formatLocalTime } from '@/utils/time';

const TIMEZONES: string[] = (() => {
  try {
    return Intl.supportedValuesOf('timeZone');
  } catch {
    return [];
  }
})();

export function SettingsLayout() {
  return (
    <div className="space-y-6">
      <PageHeader title="Settings" />
      <TabNav
        label="Settings sections"
        tabs={[
          { to: '/app/settings/profile', label: 'Profile' },
          { to: '/app/settings/preferences', label: 'Preferences' },
          { to: '/app/settings/security', label: 'Security' },
          { to: '/app/settings/ai', label: 'AI usage' },
        ]}
      />
      <div className="max-w-xl">
        <Outlet />
      </div>
    </div>
  );
}

export const SettingsIndex = () => <Navigate to="/app/settings/profile" replace />;

export function ProfileSettings() {
  const me = useMe();
  const update = useUpdateMe();
  const toast = useToast();
  const err = fieldErrors(update.error);
  if (!me.data) return null;
  const u = me.data;
  const zones = TIMEZONES.includes(u.timezone) ? TIMEZONES : [u.timezone, ...TIMEZONES];
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    update.mutate(
      { name: String(f.get('name') ?? ''), timezone: String(f.get('timezone') ?? '') },
      { onSuccess: () => toast({ title: 'Profile saved' }) },
    );
  };
  return (
    <form key={`${u.name}-${u.timezone}`} onSubmit={onSubmit} className="space-y-4" noValidate>
      <Field label="Name" htmlFor="set-name" error={err.name}>
        <Input id="set-name" name="name" defaultValue={u.name} maxLength={80} />
      </Field>
      <Field label="Username" htmlFor="set-username">
        <Input id="set-username" value={u.username} disabled readOnly />
      </Field>
      <Field label="Email" htmlFor="set-email">
        <Input id="set-email" value={u.email} disabled readOnly />
      </Field>
      <Field label="Timezone" htmlFor="set-timezone" error={err.timezone}>
        {zones.length > 1 ? (
          <Select id="set-timezone" name="timezone" defaultValue={u.timezone}>
            {zones.map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, ' ')}
              </option>
            ))}
          </Select>
        ) : (
          <Input id="set-timezone" name="timezone" defaultValue={u.timezone} />
        )}
      </Field>
      <p className="text-xs text-muted-foreground">
        Your timezone decides when "today" starts for due tasks, check-ins and streaks.
      </p>
      {!Object.keys(err).length && (
        <FormError message={update.error ? errorMessage(update.error) : null} />
      )}
      <Button type="submit" disabled={update.isPending}>
        {update.isPending ? 'Saving…' : 'Save profile'}
      </Button>
    </form>
  );
}

export function PreferenceSettings() {
  const me = useMe();
  const update = useUpdateMe();
  const toast = useToast();
  if (!me.data) return null;
  const prefs = me.data.preferences;
  return (
    <div className="space-y-4">
      <Field label="Theme" htmlFor="set-theme">
        <Select
          id="set-theme"
          value={prefs.theme}
          onChange={(e) => {
            const theme = e.target.value as Theme;
            setTheme(theme);
            update.mutate(
              { preferences: { theme } },
              { onSuccess: () => toast({ title: 'Theme saved' }) },
            );
          }}
        >
          <option value="system">Match my device</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </Select>
      </Field>
      <Field label="Week starts on" htmlFor="set-week">
        <Select
          id="set-week"
          value={String(prefs.weekStartsOn)}
          onChange={(e) =>
            update.mutate(
              { preferences: { weekStartsOn: Number(e.target.value) as 1 | 7 } },
              { onSuccess: () => toast({ title: 'Week start saved' }) },
            )
          }
        >
          <option value="1">Monday</option>
          <option value="7">Sunday</option>
        </Select>
      </Field>
      <p className="text-xs text-muted-foreground">
        Used by the calendar and by habits counted per week.
      </p>
      <FormError message={update.error ? errorMessage(update.error) : null} />
    </div>
  );
}

export function SecuritySettings() {
  const change = useChangePassword();
  const logoutAll = useLogoutAll();
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const [formKey, setFormKey] = useState(0);
  const err = fieldErrors(change.error);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    change.mutate(
      {
        currentPassword: String(f.get('currentPassword') ?? ''),
        newPassword: String(f.get('newPassword') ?? ''),
      },
      {
        onSuccess: ({ signedOut }) => {
          setFormKey((k) => k + 1);
          toast({
            title: 'Password changed',
            description: signedOut
              ? `Signed out ${signedOut} other session${signedOut === 1 ? '' : 's'}.`
              : undefined,
          });
        },
      },
    );
  };
  return (
    <div className="space-y-8">
      <form key={formKey} onSubmit={onSubmit} className="space-y-4" noValidate>
        <h2 className="text-xl font-extrabold">Change password</h2>
        <Field label="Current password" htmlFor="set-current" error={err.currentPassword}>
          <Input
            id="set-current"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
          />
        </Field>
        <Field label="New password" htmlFor="set-new" error={err.newPassword}>
          <Input
            id="set-new"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            minLength={10}
          />
        </Field>
        <p className="text-xs text-muted-foreground">
          At least 10 characters. Other devices are signed out.
        </p>
        {!Object.keys(err).length && (
          <FormError message={change.error ? errorMessage(change.error) : null} />
        )}
        <Button type="submit" disabled={change.isPending}>
          {change.isPending ? 'Changing…' : 'Change password'}
        </Button>
      </form>
      <section className="space-y-2">
        <h2 className="text-xl font-extrabold">Sessions</h2>
        <p className="text-sm text-muted-foreground">
          Sign out of TrackMate on every device, including this one.
        </p>
        <FormError message={logoutAll.error ? errorMessage(logoutAll.error) : null} />
        <Button
          variant="outline"
          disabled={logoutAll.isPending}
          onClick={async () => {
            if (
              await confirm({
                title: 'Sign out everywhere?',
                description: 'You will need to log in again on every device.',
                confirmLabel: 'Sign out everywhere',
              })
            )
              logoutAll.mutate(undefined, {
                onSettled: () => navigate('/login', { replace: true }),
              });
          }}
        >
          Sign out everywhere
        </Button>
      </section>
    </div>
  );
}

export function AiSettings() {
  const usage = useAiUsage();
  const me = useMe();
  const tz = me.data?.timezone ?? 'UTC';
  if (usage.isPending) return <Skeleton className="h-40" />;
  if (usage.isError) return <FormError message={errorMessage(usage.error)} />;
  const u = usage.data;
  const row = (label: string, used: number, limit: number, resetsAt: string | null) => (
    <div className="space-y-1">
      <div className="flex justify-between text-sm">
        <span>{label}</span>
        <span className="tabular-nums text-muted-foreground">
          {used} of {limit}
        </span>
      </div>
      <ProgressBar
        percent={limit ? Math.min(100, Math.round((used / limit) * 100)) : 0}
        label={label}
      />
      {resetsAt && (
        <p className="text-xs text-muted-foreground">
          Limit reached. The next one is available at {formatLocalTime(resetsAt, tz)} (
          {tz.replace(/_/g, ' ')} time).
        </p>
      )}
    </div>
  );
  return (
    <Card className="space-y-4 p-4">
      <p className="text-sm text-muted-foreground">
        Usage in the last {u.windowHours} hours. Plans are generated by Google Gemini; nothing is
        saved until you approve it.
      </p>
      {row(
        'AI plans and plan changes',
        u.generations.used,
        u.generations.limit,
        u.generations.resetsAt,
      )}
      {row(
        'All AI requests (assists and task batches included)',
        u.requests.used,
        u.requests.limit,
        u.requests.resetsAt,
      )}
      <p className="text-xs text-muted-foreground">
        Limits count the last 24 hours, so each use frees up 24 hours after it was made.
      </p>
      {u.provider === 'none' && <FormError message="AI generation is turned off on this server." />}
    </Card>
  );
}
