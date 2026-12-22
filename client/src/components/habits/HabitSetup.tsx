/**
 * Manual habit and metric setup (Phase 5b): add a metric (owner), add or edit a habit (editors),
 * archive a habit, and choose what the tracker's progress is based on (owner).
 */
import { METRIC_KINDS, type Habit, type Metric, type MetricKind } from '@trackmate/shared';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input, Select } from '@/components/ui/field';
import { useHabitMutations } from '@/hooks/usePlanning';
import { errorMessage, fieldErrors } from '@/lib/errors';
import type { HabitInput, ProgressModel } from '@/services/api/planning';

const KIND_LABEL: Record<MetricKind, string> = {
  number: 'Number',
  count: 'Count',
  duration_minutes: 'Minutes',
  currency: 'Money',
  rating_1_5: 'Rating 1–5',
  boolean: 'Yes / no',
  text: 'Text',
};
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function AddMetricForm({ trackerId, onDone }: { trackerId: string; onDone: () => void }) {
  const { createMetric } = useHabitMutations(trackerId);
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<MetricKind>('number');
  const [unit, setUnit] = useState('');
  const [currency, setCurrency] = useState('AUD');
  const [target, setTarget] = useState('');
  const errors = fieldErrors(createMetric.error);
  const canTarget = kind !== 'text' && kind !== 'boolean';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = Number(target);
    createMetric.mutate(
      {
        label,
        kind,
        unit: kind === 'currency' || !unit.trim() ? null : unit.trim(),
        currency: kind === 'currency' ? currency.trim().toUpperCase() : null,
        target:
          canTarget && target.trim() && Number.isFinite(t)
            ? { value: t, direction: 'increase' }
            : null,
      },
      { onSuccess: onDone },
    );
  };
  return (
    <form onSubmit={submit} className="space-y-2 rounded-md border bg-card p-3" noValidate>
      <h3 className="text-sm font-medium">New metric</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Name" htmlFor="metric-label" error={errors.label}>
          <Input
            id="metric-label"
            value={label}
            maxLength={60}
            onChange={(e) => setLabel(e.target.value)}
          />
        </Field>
        <Field label="Type" htmlFor="metric-kind" error={errors.kind}>
          <Select
            id="metric-kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as MetricKind)}
          >
            {METRIC_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </Select>
        </Field>
        {kind === 'currency' ? (
          <Field label="Currency" htmlFor="metric-currency" error={errors.currency}>
            <Input
              id="metric-currency"
              value={currency}
              maxLength={3}
              onChange={(e) => setCurrency(e.target.value)}
            />
          </Field>
        ) : (
          kind !== 'text' &&
          kind !== 'boolean' &&
          kind !== 'rating_1_5' && (
            <Field label="Unit (optional)" htmlFor="metric-unit" error={errors.unit}>
              <Input
                id="metric-unit"
                value={unit}
                maxLength={20}
                placeholder="km, pages…"
                onChange={(e) => setUnit(e.target.value)}
              />
            </Field>
          )
        )}
        {canTarget && (
          <Field label="Total target (optional)" htmlFor="metric-target" error={errors.target}>
            <Input
              id="metric-target"
              type="number"
              inputMode="decimal"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            />
          </Field>
        )}
      </div>
      {!Object.keys(errors).length && (
        <FormError message={createMetric.error ? errorMessage(createMetric.error) : null} />
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={createMetric.isPending || !label.trim()}>
          Add metric
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

type ScheduleType = Habit['schedule']['type'];

/** Create (no `habit`) or edit a habit. */
export function HabitForm({
  trackerId,
  metrics,
  habit,
  trackerEnd,
  onDone,
}: {
  trackerId: string;
  metrics: Metric[];
  habit?: Habit;
  trackerEnd: string | null;
  onDone: () => void;
}) {
  const { create, update } = useHabitMutations(trackerId);
  const mutation = habit ? update : create;
  const id = habit ? `habit-${habit.id}` : 'new-habit';
  const [title, setTitle] = useState(habit?.title ?? '');
  const [type, setType] = useState<ScheduleType>(habit?.schedule.type ?? 'daily');
  const [weekdays, setWeekdays] = useState<number[]>(
    habit?.schedule.weekdays.length ? habit.schedule.weekdays : [1, 2, 3, 4, 5],
  );
  const [times, setTimes] = useState(String(habit?.schedule.timesPerWeek ?? 3));
  const [interval, setInterval] = useState(String(habit?.schedule.intervalDays ?? 2));
  const [metricKey, setMetricKey] = useState(habit?.metricKeys[0] ?? '');
  const [targetValue, setTargetValue] = useState(habit?.target ? String(habit.target.value) : '');
  const [openEnded, setOpenEnded] = useState(habit ? habit.endDate === null : !trackerEnd);
  const errors = fieldErrors(mutation.error);
  const recordable = metrics.filter((m) => m.kind !== 'text');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const tv = Number(targetValue);
    const body: Partial<HabitInput> = {
      title,
      schedule: {
        type,
        weekdays: type === 'weekdays' ? weekdays : [],
        timesPerWeek: type === 'times_per_week' ? Number(times) : null,
        intervalDays: type === 'every_n_days' ? Number(interval) : null,
      },
      metricKeys: metricKey ? [metricKey] : [],
      target:
        metricKey && targetValue.trim() && tv > 0 ? { metricKey, value: tv, period: 'day' } : null,
    };
    if (habit) body.endDate = openEnded ? null : (habit.endDate ?? trackerEnd);
    else if (openEnded) body.endDate = null; // omitted → ends with the tracker
    if (habit) update.mutate({ id: habit.id, body }, { onSuccess: onDone });
    else create.mutate(body as HabitInput, { onSuccess: onDone });
  };

  return (
    <form onSubmit={submit} className="space-y-2 rounded-md border bg-card p-3" noValidate>
      <h3 className="text-sm font-medium">{habit ? `Edit "${habit.title}"` : 'New habit'}</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Habit" htmlFor={`${id}-title`} error={errors.title}>
          <Input
            id={`${id}-title`}
            value={title}
            maxLength={120}
            placeholder="Read 20 pages"
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field label="How often" htmlFor={`${id}-type`} error={errors['schedule.type']}>
          <Select
            id={`${id}-type`}
            value={type}
            onChange={(e) => setType(e.target.value as ScheduleType)}
          >
            <option value="daily">Every day</option>
            <option value="weekdays">On chosen days</option>
            <option value="times_per_week">Times per week</option>
            <option value="every_n_days">Every few days</option>
          </Select>
        </Field>
      </div>
      {type === 'weekdays' && (
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium">Days</legend>
          <div className="flex flex-wrap gap-2">
            {DAYS.map((d, i) => (
              <label key={d} className="flex items-center gap-1 text-sm">
                <input
                  type="checkbox"
                  checked={weekdays.includes(i + 1)}
                  onChange={(e) =>
                    setWeekdays((w) =>
                      e.target.checked ? [...w, i + 1].sort() : w.filter((x) => x !== i + 1),
                    )
                  }
                />
                {d}
              </label>
            ))}
          </div>
          {errors['schedule.weekdays'] && (
            <p className="text-xs text-destructive">{errors['schedule.weekdays']}</p>
          )}
        </fieldset>
      )}
      {type === 'times_per_week' && (
        <Field
          label="Times per week"
          htmlFor={`${id}-times`}
          error={errors['schedule.timesPerWeek']}
        >
          <Input
            id={`${id}-times`}
            type="number"
            min={1}
            max={7}
            value={times}
            onChange={(e) => setTimes(e.target.value)}
          />
        </Field>
      )}
      {type === 'every_n_days' && (
        <Field
          label="Every how many days"
          htmlFor={`${id}-interval`}
          error={errors['schedule.intervalDays']}
        >
          <Input
            id={`${id}-interval`}
            type="number"
            min={2}
            max={30}
            value={interval}
            onChange={(e) => setInterval(e.target.value)}
          />
        </Field>
      )}
      {recordable.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2">
          <Field
            label="Record a metric (optional)"
            htmlFor={`${id}-metric`}
            error={errors.metricKeys}
          >
            <Select
              id={`${id}-metric`}
              value={metricKey}
              onChange={(e) => setMetricKey(e.target.value)}
            >
              <option value="">None</option>
              {recordable.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
          {metricKey && (
            <Field label="Daily target (optional)" htmlFor={`${id}-target`} error={errors.target}>
              <Input
                id={`${id}-target`}
                type="number"
                inputMode="decimal"
                value={targetValue}
                onChange={(e) => setTargetValue(e.target.value)}
              />
            </Field>
          )}
        </div>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={openEnded}
          onChange={(e) => setOpenEnded(e.target.checked)}
          disabled={!trackerEnd && !habit?.endDate}
        />
        No end date (progress uses the last 30 days)
      </label>
      {!Object.keys(errors).length && (
        <FormError message={mutation.error ? errorMessage(mutation.error) : null} />
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={mutation.isPending || !title.trim()}>
          {habit ? 'Save habit' : 'Add habit'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** Owner setting: what the tracker's progress bar measures. */
export function ProgressSettings({
  trackerId,
  model,
  metricKey,
  hasHabits,
  metrics,
}: {
  trackerId: string;
  model: ProgressModel;
  metricKey: string | null;
  hasHabits: boolean;
  metrics: Metric[];
}) {
  const { setProgress } = useHabitMutations(trackerId);
  const targets = metrics.filter((m) => m.target);
  const value = model === 'metric_target' ? `metric_target:${metricKey ?? ''}` : model;
  return (
    <div className="space-y-1">
      <Field label="Progress is based on" htmlFor="progress-model">
        <Select
          id="progress-model"
          value={value}
          disabled={setProgress.isPending}
          onChange={(e) => {
            const [m, key] = e.target.value.split(':') as [ProgressModel, string | undefined];
            setProgress.mutate(key ? { model: m, metricKey: key } : { model: m });
          }}
        >
          <option value="tasks">Tasks</option>
          <option value="milestones">Milestones</option>
          {hasHabits && <option value="habit">Habit check-ins</option>}
          {targets.map((m) => (
            <option key={m.key} value={`metric_target:${m.key}`}>
              {m.label} target
            </option>
          ))}
        </Select>
      </Field>
      <FormError message={setProgress.error ? errorMessage(setProgress.error) : null} />
    </div>
  );
}
