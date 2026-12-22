/**
 * Generation progress by step (Phase 6): Understanding your goal → Building milestones → Planning
 * first tasks, with "Still working, Google's AI is busy." once a run has taken 20 s. The outline
 * and tasks run on the server, so the page can be left and the draft picked up later.
 */
import { Check, LoaderCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

export type ProgressStep = 'understanding' | 'outline' | 'tasks' | 'done';
export const SLOW_AFTER_MS = 20_000;

const STEPS: { key: Exclude<ProgressStep, 'done'>; label: string }[] = [
  { key: 'understanding', label: 'Understanding your goal' },
  { key: 'outline', label: 'Building milestones' },
  { key: 'tasks', label: 'Planning first tasks' },
];

/** True once `since` (an ISO time, or the first render) is `ms` in the past, while `active`. */
export function useSlow(active: boolean, since?: string | null, ms = SLOW_AFTER_MS): boolean {
  const key = since ?? 'mount';
  const [slowFor, setSlowFor] = useState<string | null>(null);
  useEffect(() => {
    if (!active) return;
    const startedAt = since ? new Date(since).getTime() : Date.now();
    const t = window.setTimeout(() => setSlowFor(key), Math.max(0, startedAt + ms - Date.now()));
    return () => window.clearTimeout(t);
  }, [active, since, ms, key]);
  return active && slowFor === key;
}

export function GenerationProgress({
  step,
  startedAt,
  leaveHint = false,
}: {
  step: ProgressStep;
  startedAt?: string | null;
  /** Explain that the user may leave (server-side steps). */
  leaveHint?: boolean;
}) {
  const current = step === 'done' ? STEPS.length : STEPS.findIndex((s) => s.key === step);
  const slow = useSlow(step !== 'done', startedAt);
  return (
    <div className="space-y-3 rounded-lg border bg-card p-4" aria-live="polite">
      <ol className="space-y-2 text-sm" aria-label="Generation progress">
        {STEPS.map((s, i) => {
          const state = i < current ? 'done' : i === current ? 'active' : 'pending';
          return (
            <li key={s.key} className="flex items-center gap-2" data-state={state}>
              {state === 'done' ? (
                <Check className="size-4 text-success" aria-hidden />
              ) : state === 'active' ? (
                <LoaderCircle className="size-4 animate-spin text-primary" aria-hidden />
              ) : (
                <span className="size-4 rounded-full border" aria-hidden />
              )}
              <span
                className={cn(
                  state === 'pending' && 'text-muted-foreground',
                  state === 'active' && 'font-medium',
                )}
              >
                {s.label}
                <span className="sr-only">
                  {state === 'done' ? ' (done)' : state === 'active' ? ' (in progress)' : ''}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
      {slow && <p className="text-sm text-muted-foreground">Still working, Google's AI is busy.</p>}
      {leaveHint && step !== 'done' && step !== 'understanding' && (
        <p className="text-xs text-muted-foreground">
          You can leave this page. The plan keeps building and waits for you under Drafts.
        </p>
      )}
    </div>
  );
}
