import { todayIn, type Habit, type Metric } from '@trackmate/shared';
import { Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ProgressBar } from '@/components/trackers/ProgressBar';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input } from '@/components/ui/field';
import { useMe } from '@/hooks/useAuth';
import { useCreateEntry, useDeleteEntry, useEntries } from '@/hooks/useHabits';
import { errorMessage, fieldErrors } from '@/lib/errors';
import { formatMetric, toEntryValues, type RawValues } from '@/utils/metricValues';
import { MetricInput } from './MetricInput';
import { formatDay } from '@/utils/time';

/** Metric totals vs target, a log form for metrics not recorded by habits, and recent logs. */
export function MetricsPanel({
  trackerId,
  metrics,
  habits,
  canEdit,
  startDate,
}: {
  trackerId: string;
  metrics: Metric[];
  habits: Habit[];
  canEdit: boolean;
  startDate: string;
}) {
  const me = useMe();
  const entries = useEntries(trackerId);
  const create = useCreateEntry(trackerId);
  const remove = useDeleteEntry(trackerId);
  const today = todayIn(me.data?.timezone ?? 'UTC');
  const [raw, setRaw] = useState<RawValues>({});
  const [date, setDate] = useState(today);
  const fromHabits = new Set(habits.flatMap((h) => h.metricKeys));
  const loggable = metrics.filter((m) => !fromHabits.has(m.key));
  const byKey = new Map(metrics.map((m) => [m.key, m]));
  const numeric = metrics.filter(
    (m) => m.kind !== 'text' && m.kind !== 'boolean' && m.aggregation !== 'none',
  );

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const values = toEntryValues(loggable, raw);
    if (!values.length) return;
    create.mutate({ date, values }, { onSuccess: () => setRaw({}) });
  };

  return (
    <section aria-label="Metrics" className="space-y-3">
      <h2 className="text-xl font-extrabold">Totals</h2>
      <ul className="grid gap-2 sm:grid-cols-2">
        {numeric.map((m) => (
          <li
            key={m.key}
            className="space-y-2 rounded-md border bg-card p-3 text-sm"
            data-testid={`metric-${m.key}`}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-medium">{m.label}</span>
              <span>
                {formatMetric(m, m.current)}
                {m.target && (
                  <span className="text-muted-foreground">
                    {' '}
                    of {formatMetric(m, m.target.value)}
                  </span>
                )}
              </span>
            </div>
            {m.target && (
              <ProgressBar percent={m.progress ?? 0} label={`${m.label} toward target`} />
            )}
            {!m.target && (
              <p className="text-xs text-muted-foreground">
                {m.aggregation === 'sum' ? 'Total so far' : m.aggregation}
              </p>
            )}
          </li>
        ))}
      </ul>

      {canEdit && loggable.length > 0 && (
        <form
          onSubmit={onSubmit}
          className="space-y-3 rounded-md border bg-card p-4"
          aria-label="Log values"
          noValidate
        >
          <div className="grid gap-2 sm:grid-cols-2">
            {loggable.map((m) => (
              <MetricInput
                key={m.key}
                metric={m}
                idPrefix="log"
                value={raw[m.key]}
                disabled={create.isPending}
                onChange={(v) => setRaw({ ...raw, [m.key]: v })}
              />
            ))}
            <Field label="Date" htmlFor="log-date" error={fieldErrors(create.error).date}>
              <Input
                id="log-date"
                type="date"
                value={date}
                min={startDate}
                max={today}
                onChange={(e) => setDate(e.target.value || today)}
              />
            </Field>
          </div>
          <Button
            type="submit"
            size="sm"
            disabled={create.isPending || toEntryValues(loggable, raw).length === 0}
          >
            Log
          </Button>
          <FormError
            message={
              Object.keys(fieldErrors(create.error)).includes('date')
                ? null
                : errorMessage(create.error)
            }
          />
        </form>
      )}

      {loggable.length > 0 && (entries.data?.length ?? 0) > 0 && (
        <div className="space-y-1">
          <h3 className="text-sm font-medium">Recent entries</h3>
          <ul className="divide-y rounded-md border bg-card text-sm">
            {entries.data!.map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-3 py-2">
                <span className="w-24 text-muted-foreground">{formatDay(e.date)}</span>
                <span className="flex-1">
                  {e.values
                    .map(
                      (v) =>
                        `${byKey.get(v.metric)?.label ?? v.metric}: ${formatMetric(byKey.get(v.metric) ?? { kind: 'number', unit: null, currency: null }, v.value)}`,
                    )
                    .join(' · ')}
                </span>
                {canEdit && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete entry from ${e.date}`}
                    disabled={remove.isPending}
                    onClick={() => remove.mutate(e.id)}
                  >
                    <Trash2 />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
