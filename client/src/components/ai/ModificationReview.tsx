/**
 * Side-by-side review of AI-proposed plan changes (Phase 7, ARCHITECTURE §5.6). Each change shows
 * the current values next to the proposed ones; the user picks which to apply. Removals are never
 * pre-selected and "Select all" skips them; a task in a new milestone pulls that milestone in.
 */
import type {
  ChangeFields,
  ModificationOperationDto,
  ModificationProposal,
} from '@trackmate/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/ui/field';
import { Badge, Card } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';
import { formatDay } from '@/utils/time';

const OP_LABEL: Record<ModificationOperationDto['op'], string> = {
  update_task: 'Change task',
  create_task: 'New task',
  update_milestone: 'Change milestone',
  create_milestone: 'New milestone',
  propose_remove_task: 'Remove task',
};
const FIELDS: { key: keyof ChangeFields; label: string }[] = [
  { key: 'title', label: 'Title' },
  { key: 'description', label: 'Description' },
  { key: 'dueDate', label: 'Due' },
  { key: 'priority', label: 'Priority' },
  { key: 'estimatedMinutes', label: 'Estimate' },
  { key: 'milestone', label: 'Milestone' },
];

function show(key: keyof ChangeFields, v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (key === 'estimatedMinutes') return `${String(v)} min`;
  if (key === 'priority') return String(v)[0]!.toUpperCase() + String(v).slice(1);
  return String(v);
}

function Diff({ op }: { op: ModificationOperationDto }) {
  if (op.removal) {
    return (
      <div className="grid gap-2 text-sm sm:grid-cols-2">
        <div className="rounded-md border p-2">
          <p className="mb-1 text-xs font-medium text-muted-foreground">Current</p>
          <p>{op.before?.title ?? op.target?.title}</p>
          {op.before?.dueDate && (
            <p className="text-muted-foreground">Due {formatDay(op.before.dueDate)}</p>
          )}
        </div>
        <div className="rounded-md border border-destructive/40 bg-destructive/5 p-2">
          <p className="mb-1 text-xs font-medium text-muted-foreground">Proposed</p>
          <p className="text-destructive">Removed from the plan</p>
        </div>
      </div>
    );
  }
  const rows = FIELDS.filter((f) => f.key in op.after);
  return (
    <div className="grid gap-2 text-sm sm:grid-cols-2">
      <div className="rounded-md border p-2" aria-label="Current">
        <p className="mb-1 text-xs font-medium text-muted-foreground">Current</p>
        {op.before === null ? (
          <p className="text-muted-foreground">Doesn't exist yet</p>
        ) : (
          <dl className="space-y-1">
            {rows.map((f) => (
              <div key={f.key} className="flex gap-2">
                <dt className="w-20 shrink-0 text-muted-foreground">{f.label}</dt>
                <dd className="min-w-0 break-words line-through decoration-muted-foreground/60">
                  {show(f.key, op.before?.[f.key])}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <div className="rounded-md border border-success/40 bg-success/5 p-2" aria-label="Proposed">
        <p className="mb-1 text-xs font-medium text-muted-foreground">Proposed</p>
        <dl className="space-y-1">
          {rows.map((f) => (
            <div key={f.key} className="flex gap-2">
              <dt className="w-20 shrink-0 text-muted-foreground">{f.label}</dt>
              <dd className="min-w-0 break-words font-medium">{show(f.key, op.after[f.key])}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

export function ModificationReview({
  proposal,
  canApply,
  applying,
  error,
  onApply,
  onDiscard,
}: {
  proposal: ModificationProposal;
  canApply: boolean;
  applying: boolean;
  error: string | null;
  onApply: (ids: string[]) => void;
  onDiscard: () => void;
}) {
  const ops = proposal.operations;
  const [selected, setSelected] = useState(
    () => new Set(ops.filter((o) => !o.removal).map((o) => o.id)),
  );
  const dependents = (id: string) => ops.filter((o) => o.requires.includes(id)).map((o) => o.id);
  const toggle = (op: ModificationOperationDto, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) {
        n.add(op.id);
        op.requires.forEach((r) => n.add(r));
      } else {
        n.delete(op.id);
        dependents(op.id).forEach((d) => n.delete(d));
      }
      return n;
    });
  const nonRemovals = ops.filter((o) => !o.removal);

  return (
    <section aria-label="Proposed changes" className="space-y-4">
      <Card className="space-y-2 p-4">
        <h3 className="text-lg font-bold">Suggested changes</h3>
        <p className="text-sm">{proposal.summary}</p>
        {proposal.warnings.length > 0 && (
          <ul className="list-disc pl-5 text-xs text-muted-foreground">
            {proposal.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          Nothing changes until you apply. Completed work is never touched.
        </p>
      </Card>

      {ops.length === 0 ? (
        <p className="text-sm text-muted-foreground">The AI found nothing to change.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setSelected(new Set(nonRemovals.map((o) => o.id)))}
              disabled={!canApply}
            >
              Select all changes
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSelected(new Set())}
              disabled={!canApply}
            >
              Select none
            </Button>
            <span className="text-sm text-muted-foreground">
              {selected.size} of {ops.length} selected
              {ops.some((o) => o.removal) && ' · removals are never selected automatically'}
            </span>
          </div>
          <ul className="space-y-3">
            {ops.map((op) => (
              <li key={op.id}>
                <Card className={cn('space-y-3 p-3 sm:p-4', op.removal && 'border-destructive/40')}>
                  <label className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      className="mt-1 size-4 shrink-0 accent-[var(--color-primary)]"
                      checked={selected.has(op.id)}
                      disabled={!canApply}
                      onChange={(e) => toggle(op, e.target.checked)}
                      aria-describedby={`${op.id}-reason`}
                    />
                    <span className="min-w-0 space-y-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={
                            op.removal ? 'destructive' : op.before === null ? 'success' : 'primary'
                          }
                        >
                          {OP_LABEL[op.op]}
                        </Badge>
                        <span className="font-medium">{op.target?.title ?? op.after.title}</span>
                      </span>
                      <span id={`${op.id}-reason`} className="block text-sm text-muted-foreground">
                        {op.reason}
                        {op.requires.length > 0 && ' (also applies its new milestone)'}
                      </span>
                    </span>
                  </label>
                  <Diff op={op} />
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        {canApply && ops.length > 0 && (
          <Button disabled={applying || selected.size === 0} onClick={() => onApply([...selected])}>
            {applying
              ? 'Applying…'
              : `Apply ${selected.size} change${selected.size === 1 ? '' : 's'}`}
          </Button>
        )}
        <Button variant="ghost" onClick={onDiscard} disabled={applying}>
          {ops.length ? 'Discard' : 'Close'}
        </Button>
      </div>
    </section>
  );
}
