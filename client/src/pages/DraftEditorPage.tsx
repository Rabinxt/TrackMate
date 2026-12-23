import {
  CATEGORY_PRESETS,
  PRIORITIES,
  validateDraft,
  type NewTrackerDraft,
  type Priority,
  type Proposal,
} from '@trackmate/shared';
import { ArrowLeft, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { FullPageSpinner } from '@/components/auth/RequireAuth';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input, Select } from '@/components/ui/field';
import { GenerationProgress } from '@/components/ai/GenerationProgress';
import { aiUnavailable, proposalKey, useProposal } from '@/hooks/useGeneration';
import { errorMessage } from '@/lib/errors';
import { aiApi } from '@/services/api/ai';
import { ApiError } from '@/services/api/client';
import { canRegenerate, draftReducer, type DraftAction } from '@/utils/draft';
import { useQueryClient } from '@tanstack/react-query';
import { keys } from '@/hooks/useTrackers';

type SaveState = 'saved' | 'dirty' | 'saving' | 'error';

/**
 * Preview and edit a generated plan; nothing is created until "Save tracker". While the outline
 * and first tasks are still being generated on the server, shows the progress (polled), so this
 * page can be left and reopened from Drafts at any time.
 */
export function DraftEditorPage() {
  const { id = '' } = useParams();
  const query = useProposal(id);
  const qc = useQueryClient();
  const [retryError, setRetryError] = useState<unknown>(null);
  if (query.isPending) return <FullPageSpinner />;
  if (query.isError) {
    const gone = query.error instanceof ApiError && query.error.status === 404;
    return (
      <div className="space-y-4 py-12 text-center">
        <h1 className="text-3xl font-extrabold">
          {gone ? 'This plan no longer exists' : 'Could not load this plan'}
        </h1>
        <p className="text-muted-foreground">
          {gone ? 'It may have expired. Generate a new one.' : errorMessage(query.error)}
        </p>
        <Button asChild>
          <Link to="/app/new">Create a new plan</Link>
        </Button>
      </div>
    );
  }
  const p = query.data;
  if (p.status === 'applied' && p.appliedTrackerId) {
    return (
      <div className="space-y-4 py-12 text-center">
        <h1 className="text-3xl font-extrabold">This plan has been saved</h1>
        <Button asChild>
          <Link to={`/app/trackers/${p.appliedTrackerId}`}>Open the tracker</Link>
        </Button>
      </div>
    );
  }
  if (p.status === 'clarifying') {
    return (
      <div className="space-y-4 py-12 text-center">
        <h1 className="text-3xl font-extrabold">This plan needs your answers</h1>
        <Button asChild>
          <Link to={`/app/new?proposal=${p.id}`}>Answer the questions</Link>
        </Button>
      </div>
    );
  }
  const g = p.generation;
  const incomplete = !p.draft || p.needsTasks;
  if (g.state === 'running') {
    return (
      <div className="mx-auto max-w-xl space-y-4 py-8">
        <h1 className="text-3xl font-extrabold">Building your plan</h1>
        <p className="line-clamp-3 text-sm text-muted-foreground">{p.prompt}</p>
        <GenerationProgress step={g.step ?? 'outline'} startedAt={g.startedAt} leaveHint />
      </div>
    );
  }
  if (incomplete) {
    const retry = async () => {
      setRetryError(null);
      try {
        qc.setQueryData(proposalKey(p.id), await aiApi.generate(p.id));
      } catch (err) {
        setRetryError(err);
      }
    };
    const failure = g.state === 'failed' ? g.error : null;
    return (
      <div className="mx-auto max-w-xl space-y-4 py-8">
        <h1 className="text-3xl font-extrabold">
          {failure
            ? 'Planning stopped'
            : p.draft
              ? 'Your plan needs its first tasks'
              : 'This plan is not built yet'}
        </h1>
        <p className="line-clamp-3 text-sm text-muted-foreground">{p.prompt}</p>
        {failure && <FormError message={failure.message} />}
        <FormError message={retryError ? errorMessage(retryError) : null} />
        <div className="flex flex-wrap gap-2">
          {failure?.code !== 'AI_QUOTA_EXCEEDED' && (
            <Button onClick={() => void retry()}>
              <RefreshCw /> {failure ? 'Try again' : 'Continue planning'}
            </Button>
          )}
          <Button
            asChild
            variant={
              failure && ['AI_UNAVAILABLE', 'AI_QUOTA_EXCEEDED'].includes(failure.code)
                ? 'default'
                : 'ghost'
            }
          >
            <Link to="/app/trackers?create=manual">Create the tracker manually instead</Link>
          </Button>
        </div>
      </div>
    );
  }
  return <Editor proposal={p} />;
}

function Editor({ proposal }: { proposal: Proposal }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [draft, dispatchRaw] = useReducer(draftReducer, proposal.draft!);
  const [revision, setRevision] = useState(proposal.revision);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [instruction, setInstruction] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ draft, revision });
  // Keep the latest draft/revision for the debounced autosave and save (outside render).
  useEffect(() => {
    latest.current = { draft, revision };
  }, [draft, revision]);

  const issues = useMemo(() => validateDraft(draft), [draft]);
  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');

  /** Autosave the current draft (only when it is valid; the server re-validates). */
  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const { draft: d, revision: r } = latest.current;
    if (validateDraft(d).some((i) => i.severity === 'error')) return false;
    setSaveState('saving');
    try {
      const saved = await aiApi.patch(proposal.id, d, r);
      setRevision(saved.revision);
      latest.current.revision = saved.revision;
      setSaveState('saved');
      return true;
    } catch (err) {
      setError(err);
      setSaveState('error');
      return false;
    }
  }, [proposal.id]);

  const dispatch = (action: DraftAction) => {
    dispatchRaw(action);
    setSaveState('dirty');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 800);
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  /** Replaces the draft with a server result (AI actions). */
  const adopt = (p: Proposal) => {
    dispatchRaw({ type: 'replace', draft: p.draft! });
    setRevision(p.revision);
    latest.current = { draft: p.draft!, revision: p.revision };
    setSaveState('saved');
  };

  const runAi = async (label: string, fn: () => Promise<Proposal>) => {
    setError(null);
    if (saveState === 'dirty' && !(await flush())) return;
    setBusy(label);
    try {
      adopt(await fn());
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  };

  const improve = () =>
    runAi('Improving the plan…', async () => {
      let p = await aiApi.outline(proposal.id, instruction.trim());
      if (p.needsTasks) p = await aiApi.tasks(p.id);
      setInstruction('');
      return p;
    });

  const save = async () => {
    setError(null);
    if (timer.current) clearTimeout(timer.current);
    setBusy('Saving tracker…');
    try {
      const { draft: d, revision: r } = latest.current;
      const tracker = await aiApi.save(proposal.id, r, d);
      await qc.invalidateQueries({ queryKey: keys.trackers });
      qc.removeQueries({ queryKey: ['proposal', proposal.id] });
      navigate(`/app/trackers/${tracker.id}`, { replace: true });
    } catch (err) {
      setError(err);
      setBusy(null);
    }
  };

  const discard = async () => {
    if (!window.confirm('Discard this plan? Nothing has been saved.')) return;
    try {
      await aiApi.reject(proposal.id);
    } finally {
      navigate('/app', { replace: true });
    }
  };

  const tasksFor = (ref: string | null) => draft.tasks.filter((t) => t.milestoneRef === ref);
  const sectionTitle = new Map(draft.sections.map((s) => [s.ref, s.title]));
  const disabled = !!busy;

  return (
    <div className="space-y-6 pb-24">
      <Link
        to="/app/new"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> New prompt
      </Link>

      <section className="space-y-3 rounded-md border bg-card p-4" aria-label="Plan details">
        <p className="text-sm font-bold text-muted-foreground">Preview · not saved yet</p>
        <Field label="Title" htmlFor="d-title">
          <Input
            id="d-title"
            value={draft.title}
            disabled={disabled}
            onChange={(e) => dispatch({ type: 'setField', field: 'title', value: e.target.value })}
          />
        </Field>
        <Field label="Goal" htmlFor="d-goal">
          <Input
            id="d-goal"
            value={draft.goal}
            disabled={disabled}
            onChange={(e) => dispatch({ type: 'setField', field: 'goal', value: e.target.value })}
          />
        </Field>
        <Field label="Description" htmlFor="d-desc">
          <Input
            id="d-desc"
            value={draft.description}
            disabled={disabled}
            onChange={(e) =>
              dispatch({ type: 'setField', field: 'description', value: e.target.value })
            }
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Start date (moves all dates)" htmlFor="d-start">
            <Input
              id="d-start"
              type="date"
              value={draft.startDate}
              disabled={disabled}
              onChange={(e) =>
                e.target.value && dispatch({ type: 'setStartDate', date: e.target.value })
              }
            />
          </Field>
          <Field label="Target date" htmlFor="d-target">
            <Input
              id="d-target"
              type="date"
              value={draft.targetDate ?? ''}
              disabled={disabled}
              onChange={(e) => dispatch({ type: 'setTargetDate', date: e.target.value || null })}
            />
          </Field>
        </div>
        <p className="text-sm text-muted-foreground" data-testid="draft-summary">
          {CATEGORY_PRESETS[draft.category].label} · {draft.milestones.length} milestones ·{' '}
          {draft.tasks.length} tasks
          {draft.habits.length > 0 &&
            ` · ${draft.habits.length} habit${draft.habits.length > 1 ? 's' : ''}`}
          {draft.generatedThrough && ` · tasks planned through ${draft.generatedThrough}`}
        </p>
      </section>

      {errors.length > 0 && (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
        >
          <p className="font-medium">Fix these before saving:</p>
          <ul className="list-disc pl-5">
            {errors.slice(0, 6).map((e, i) => (
              <li key={i}>{e.message}</li>
            ))}
          </ul>
        </div>
      )}
      {warnings.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Note: {warnings.map((w) => w.message).join('; ')}
        </p>
      )}

      {(draft.habits.length > 0 || draft.metrics.length > 0) && (
        <section className="grid gap-3 sm:grid-cols-2" aria-label="Habits and metrics">
          {draft.habits.map((h) => (
            <div key={h.ref} className="rounded-md border bg-card p-3 text-sm">
              <p className="font-medium">Habit: {h.title}</p>
              <p className="text-muted-foreground">
                {h.scheduleType.replace(/_/g, ' ')}
                {h.target &&
                  ` · target ${h.target.value} ${draft.metrics.find((m) => m.key === h.target!.metricKey)?.unit ?? ''} per ${h.target.period}`}
              </p>
            </div>
          ))}
          {draft.metrics.map((m) => (
            <div key={m.key} className="rounded-md border bg-card p-3 text-sm">
              <p className="font-medium">Records: {m.label}</p>
              <p className="text-muted-foreground">
                {m.kind.replace(/_/g, ' ')}
                {m.unit && ` (${m.unit})`}
                {m.targetValue !== null && ` · total target ${m.targetValue}`}
              </p>
            </div>
          ))}
        </section>
      )}

      {draft.milestones.map((m) => (
        <section
          key={m.ref}
          className="space-y-2 rounded-md border bg-card p-4"
          aria-label={`Milestone ${m.title}`}
        >
          {m.sectionRef && (
            <p className="text-sm font-bold text-muted-foreground">
              {sectionTitle.get(m.sectionRef)}
            </p>
          )}
          <div className="grid gap-2 sm:grid-cols-[1fr_10rem_auto_auto] sm:items-end">
            <Field label="Milestone" htmlFor={`m-${m.ref}`}>
              <Input
                id={`m-${m.ref}`}
                value={m.title}
                disabled={disabled}
                onChange={(e) =>
                  dispatch({
                    type: 'updateMilestone',
                    ref: m.ref,
                    patch: { title: e.target.value },
                  })
                }
              />
            </Field>
            <Field label="Due" htmlFor={`md-${m.ref}`}>
              <Input
                id={`md-${m.ref}`}
                type="date"
                value={m.dueDate ?? ''}
                disabled={disabled}
                onChange={(e) =>
                  dispatch({
                    type: 'updateMilestone',
                    ref: m.ref,
                    patch: { dueDate: e.target.value || null },
                  })
                }
              />
            </Field>
            {canRegenerate(draft, m.ref) ? (
              <Button
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => {
                  if (
                    window.confirm(`Replace the tasks of "${m.title}" with newly generated ones?`)
                  ) {
                    void runAi('Regenerating tasks…', () =>
                      aiApi.regenerateMilestone(proposal.id, m.ref),
                    );
                  }
                }}
              >
                <RefreshCw /> Regenerate tasks
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground">Tasks come in a later batch</span>
            )}
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Remove milestone ${m.title}`}
              disabled={disabled}
              onClick={() => dispatch({ type: 'removeMilestone', ref: m.ref })}
            >
              <Trash2 />
            </Button>
          </div>
          <TaskRows tasks={tasksFor(m.ref)} dispatch={dispatch} disabled={disabled} />
          <AddRow
            label="Add task"
            disabled={disabled}
            onAdd={(title) =>
              dispatch({ type: 'addTask', milestoneRef: m.ref, title, dueDate: null })
            }
          />
        </section>
      ))}

      {tasksFor(null).length > 0 && (
        <section className="space-y-2 rounded-md border bg-card p-4" aria-label="Other tasks">
          <h2 className="text-xl font-extrabold">Other tasks</h2>
          <TaskRows tasks={tasksFor(null)} dispatch={dispatch} disabled={disabled} />
        </section>
      )}

      {draft.modules.plan && (
        <AddRow
          label="Add milestone"
          disabled={disabled}
          onAdd={(title) => dispatch({ type: 'addMilestone', title, dueDate: draft.targetDate })}
        />
      )}

      <section
        className="space-y-2 rounded-md border border-dashed p-4"
        aria-label="Ask AI to improve"
      >
        <Field label="Ask AI to improve the whole plan" htmlFor="improve">
          <Input
            id="improve"
            value={instruction}
            disabled={disabled}
            placeholder="e.g. Make it easier for a beginner"
            onChange={(e) => setInstruction(e.target.value)}
          />
        </Field>
        <Button
          variant="outline"
          disabled={disabled || instruction.trim().length < 3}
          onClick={() => {
            if (window.confirm('This regenerates the plan and replaces your edits. Continue?'))
              void improve();
          }}
        >
          <Sparkles /> Ask AI to improve
        </Button>
      </section>

      {draft.recommendations.length > 0 && (
        <section className="text-sm text-muted-foreground" aria-label="Recommendations">
          <p className="font-medium text-foreground">Tips</p>
          <ul className="list-disc pl-5">
            {draft.recommendations.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </section>
      )}

      {/* Sticky inside the main column, so it never covers the sidebar. */}
      <div className="sticky bottom-0 z-20 -mx-4 border-t-2 bg-background sm:-mx-8">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-4 py-3">
          <span className="text-sm text-muted-foreground" aria-live="polite">
            {busy ??
              (saveState === 'saving'
                ? 'Saving draft…'
                : saveState === 'dirty'
                  ? 'Unsaved changes'
                  : saveState === 'error'
                    ? 'Draft not saved'
                    : 'Draft saved')}
          </span>
          <div className="ml-auto flex gap-2">
            <Button variant="ghost" disabled={disabled} onClick={() => void discard()}>
              Discard
            </Button>
            <Button disabled={disabled || errors.length > 0} onClick={() => void save()}>
              Save tracker
            </Button>
          </div>
        </div>
        {error != null && (
          <div className="mx-auto max-w-5xl space-y-2 px-4 pb-3">
            <FormError message={errorMessage(error)} />
            {aiUnavailable(error) && (
              <p className="text-sm text-muted-foreground">
                You can still edit and save this plan; only AI changes are unavailable.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function TaskRows({
  tasks,
  dispatch,
  disabled,
}: {
  tasks: NewTrackerDraft['tasks'];
  dispatch: (a: DraftAction) => void;
  disabled: boolean;
}) {
  if (tasks.length === 0) return <p className="text-sm text-muted-foreground">No tasks yet.</p>;
  return (
    <ul className="divide-y rounded-md border">
      {tasks.map((t) => (
        <li
          key={t.ref}
          className="grid gap-2 p-2 sm:grid-cols-[1fr_9.5rem_5rem_7rem_auto] sm:items-center"
        >
          <Input
            aria-label="Task title"
            value={t.title}
            disabled={disabled}
            onChange={(e) =>
              dispatch({ type: 'updateTask', ref: t.ref, patch: { title: e.target.value } })
            }
          />
          <Input
            aria-label={`Due date for ${t.title}`}
            type="date"
            value={t.dueDate ?? ''}
            disabled={disabled}
            onChange={(e) =>
              dispatch({
                type: 'updateTask',
                ref: t.ref,
                patch: { dueDate: e.target.value || null },
              })
            }
          />
          <Input
            aria-label={`Minutes for ${t.title}`}
            type="number"
            min={0}
            max={1440}
            value={t.estimatedMinutes ?? ''}
            disabled={disabled}
            onChange={(e) =>
              dispatch({
                type: 'updateTask',
                ref: t.ref,
                patch: { estimatedMinutes: e.target.value === '' ? null : Number(e.target.value) },
              })
            }
          />
          <Select
            aria-label={`Priority for ${t.title}`}
            value={t.priority}
            disabled={disabled}
            onChange={(e) =>
              dispatch({
                type: 'updateTask',
                ref: t.ref,
                patch: { priority: e.target.value as Priority },
              })
            }
          >
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </Select>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove ${t.title}`}
            disabled={disabled}
            onClick={() => dispatch({ type: 'removeTask', ref: t.ref })}
          >
            <Trash2 />
          </Button>
        </li>
      ))}
    </ul>
  );
}

function AddRow({
  label,
  onAdd,
  disabled,
}: {
  label: string;
  onAdd: (title: string) => void;
  disabled: boolean;
}) {
  const [value, setValue] = useState('');
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!value.trim()) return;
        onAdd(value.trim());
        setValue('');
      }}
    >
      <Input
        aria-label={label}
        placeholder={`${label}…`}
        value={value}
        disabled={disabled}
        onChange={(e) => setValue(e.target.value)}
      />
      <Button type="submit" variant="outline" size="sm" disabled={disabled || !value.trim()}>
        {label}
      </Button>
    </form>
  );
}
