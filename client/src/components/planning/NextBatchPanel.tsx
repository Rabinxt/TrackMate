/**
 * Next-batch task generation (D1): AI proposes the next weeks of tasks from the current plan and
 * progress; the user reviews, deselects or renames tasks, and applies. Nothing is written before
 * "Add tasks". An open batch survives a reload (it is stored server-side until it expires).
 */
import type { Milestone, TaskBatchProposal, TrackerDetail } from '@trackmate/shared';
import { Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AiLimitNotice, useAiLimit } from '@/components/ai/AiLimitNotice';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input, Select } from '@/components/ui/field';
import { useBatchMutations, useOpenBatch } from '@/hooks/usePlanning';
import { errorMessage } from '@/lib/errors';
import { formatDay } from '@/utils/time';

const SLOW_AFTER_MS = 20_000;

function Preview({
  batch,
  milestones,
  trackerId,
}: {
  batch: TaskBatchProposal;
  milestones: Milestone[];
  trackerId: string;
}) {
  const { apply, reject } = useBatchMutations(trackerId);
  const [selected, setSelected] = useState(() => new Set(batch.tasks.map((t) => t.ref)));
  const [titles, setTitles] = useState<Record<string, string>>({});
  const milestoneTitle = new Map(milestones.map((m) => [m.id, m.title]));
  const busy = apply.isPending || reject.isPending;

  const submit = () => {
    const edits: Record<string, { title: string }> = {};
    for (const t of batch.tasks) {
      const title = titles[t.ref]?.trim();
      if (selected.has(t.ref) && title && title !== t.title) edits[t.ref] = { title };
    }
    apply.mutate({ id: batch.id, acceptedRefs: [...selected], edits });
  };

  return (
    <div className="space-y-3" aria-label="Proposed tasks">
      <p className="text-sm">
        Proposed tasks for <strong>{batch.window.from}</strong> to{' '}
        <strong>{batch.window.to}</strong>. Untick anything you don't want, or rename it. Nothing is
        added until you confirm.
      </p>
      {batch.warnings.length > 0 && (
        <ul className="list-disc pl-5 text-xs text-muted-foreground">
          {batch.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      <ul className="divide-y rounded-md border">
        {batch.tasks.map((t) => (
          <li key={t.ref} className="flex items-start gap-2 p-2">
            <input
              type="checkbox"
              className="mt-2.5"
              aria-label={`Include ${t.title}`}
              checked={selected.has(t.ref)}
              onChange={(e) =>
                setSelected((s) => {
                  const n = new Set(s);
                  if (e.target.checked) n.add(t.ref);
                  else n.delete(t.ref);
                  return n;
                })
              }
            />
            <div className="min-w-0 flex-1 space-y-1">
              <Input
                aria-label={`Title for ${t.title}`}
                value={titles[t.ref] ?? t.title}
                maxLength={200}
                disabled={!selected.has(t.ref)}
                onChange={(e) => setTitles((x) => ({ ...x, [t.ref]: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground">
                {t.dueDate ?? 'No date'}
                {t.estimatedMinutes ? ` · ${t.estimatedMinutes} min` : ''}
                {t.milestoneId && milestoneTitle.get(t.milestoneId)
                  ? ` · ${milestoneTitle.get(t.milestoneId)}`
                  : ''}
              </p>
            </div>
          </li>
        ))}
      </ul>
      <FormError message={errorMessage(apply.error ?? reject.error)} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy} onClick={submit}>
          Add {selected.size} task{selected.size === 1 ? '' : 's'}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => reject.mutate(batch.id)}>
          Discard
        </Button>
      </div>
    </div>
  );
}

export function NextBatchPanel({
  trackerId,
  plannedThrough,
  nextBatch,
  milestones,
}: {
  trackerId: string;
  plannedThrough: string;
  /** From the server (viewer's timezone): open, too early (planned 4+ weeks ahead) or complete. */
  nextBatch: NonNullable<TrackerDetail['nextBatch']>;
  milestones: Milestone[];
}) {
  const open = useOpenBatch(trackerId, true);
  const batchLimit = useAiLimit('request');
  const { generate } = useBatchMutations(trackerId);
  const [weeks, setWeeks] = useState('2');
  const [slow, setSlow] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!generate.isPending) return;
    const t = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => {
      window.clearTimeout(t);
      setSlow(false);
    };
  }, [generate.isPending]);
  useEffect(() => () => abort.current?.abort(), []);

  // After "Stop waiting" the server keeps going; look for its result a little later.
  const { refetch } = open;
  useEffect(() => {
    if (!(generate.error instanceof DOMException)) return;
    const t = window.setTimeout(() => void refetch(), 15_000);
    return () => window.clearTimeout(t);
  }, [generate.error, refetch]);

  const batch = open.data ?? null;
  return (
    <section aria-label="Plan next weeks" className="space-y-3 rounded-md border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-extrabold">AI plan</h2>
        <p className="text-sm text-muted-foreground">
          Tasks planned through {formatDay(plannedThrough)}
        </p>
      </div>
      {open.isPending ? (
        <p className="text-sm text-muted-foreground">Checking for proposed tasks…</p>
      ) : batch ? (
        <Preview key={batch.id} batch={batch} milestones={milestones} trackerId={trackerId} />
      ) : nextBatch.status === 'complete' ? (
        <p className="text-sm text-muted-foreground">Every week of the plan has tasks.</p>
      ) : nextBatch.status === 'too_early' && !generate.isPending ? (
        <p className="text-sm text-muted-foreground">
          Tasks are planned 4 weeks ahead. You can plan the next weeks from{' '}
          {nextBatch.opensOn ? formatDay(nextBatch.opensOn) : 'later'}, so they can follow how the
          plan is going.
        </p>
      ) : generate.isPending ? (
        <div className="space-y-2" role="status">
          <p className="text-sm">Planning the next tasks from your progress…</p>
          {slow && (
            <p className="text-sm text-muted-foreground">Still working, Google's AI is busy.</p>
          )}
          <Button size="sm" variant="ghost" onClick={() => abort.current?.abort()}>
            Stop waiting
          </Button>
          <p className="text-xs text-muted-foreground">
            You can leave this page: finished tasks wait here for your review.
          </p>
        </div>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-36">
            <Field label="Weeks to plan" htmlFor="batch-weeks">
              <Select id="batch-weeks" value={weeks} onChange={(e) => setWeeks(e.target.value)}>
                {[1, 2, 3, 4].map((w) => (
                  <option key={w} value={w}>
                    {w} week{w === 1 ? '' : 's'}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Button
            size="sm"
            disabled={batchLimit.blocked}
            onClick={() => {
              abort.current = new AbortController();
              generate.mutate({ weeks: Number(weeks), signal: abort.current.signal });
            }}
          >
            <Sparkles /> Plan next weeks
          </Button>
        </div>
      )}
      {!batch && nextBatch.status === 'available' && <AiLimitNotice kind="request" />}
      {!generate.isPending && (
        <FormError
          message={
            generate.error && !(generate.error instanceof DOMException)
              ? errorMessage(generate.error)
              : null
          }
        />
      )}
      {open.isError && <FormError message={errorMessage(open.error)} />}
    </section>
  );
}
