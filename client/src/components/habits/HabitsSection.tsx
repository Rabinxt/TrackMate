/** A tracker's habits: cards with check-ins, manual add/edit/archive, and metric setup. */
import type { Habit, Metric } from '@trackmate/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useConfirm, useToast } from '@/components/ui/feedback';
import { FormError } from '@/components/ui/field';
import { useHabitMutations } from '@/hooks/usePlanning';
import { errorMessage } from '@/lib/errors';
import { HabitCard } from './HabitCard';
import { AddMetricForm, HabitForm } from './HabitSetup';

export function HabitsSection({
  trackerId,
  habits,
  metrics,
  canEdit,
  isOwner,
  trackerEnd,
}: {
  trackerId: string;
  habits: Habit[];
  metrics: Metric[];
  canEdit: boolean;
  isOwner: boolean;
  trackerEnd: string | null;
}) {
  const [adding, setAdding] = useState<'habit' | 'metric' | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const { archive } = useHabitMutations(trackerId);
  const confirm = useConfirm();
  const toast = useToast();
  return (
    <section aria-label="Habits" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-extrabold">Habits</h2>
        {canEdit && !adding && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setAdding('habit')}>
              Add habit
            </Button>
            {isOwner && (
              <Button size="sm" variant="outline" onClick={() => setAdding('metric')}>
                Add metric
              </Button>
            )}
          </div>
        )}
      </div>
      {adding === 'habit' && (
        <HabitForm
          trackerId={trackerId}
          metrics={metrics}
          trackerEnd={trackerEnd}
          onDone={() => setAdding(null)}
        />
      )}
      {adding === 'metric' && (
        <AddMetricForm trackerId={trackerId} onDone={() => setAdding(null)} />
      )}
      {habits.length === 0 && !adding && (
        <p className="text-sm text-muted-foreground">
          No habits yet. Add one to check in on a schedule and build a streak.
        </p>
      )}
      {habits.map((h) =>
        editing === h.id ? (
          <HabitForm
            key={h.id}
            trackerId={trackerId}
            metrics={metrics}
            habit={h}
            trackerEnd={trackerEnd}
            onDone={() => setEditing(null)}
          />
        ) : (
          <div key={h.id} className="space-y-1">
            <HabitCard habit={h} metrics={metrics} trackerId={trackerId} canEdit={canEdit} />
            {canEdit && (
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => setEditing(h.id)}>
                  Edit habit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={archive.isPending}
                  onClick={async () => {
                    if (
                      await confirm({
                        title: `Archive "${h.title}"?`,
                        description: 'It stops appearing and counting; its check-ins are kept.',
                        confirmLabel: 'Archive',
                      })
                    )
                      archive.mutate(h.id, { onSuccess: () => toast({ title: 'Habit archived' }) });
                  }}
                >
                  Archive
                </Button>
              </div>
            )}
          </div>
        ),
      )}
      <FormError message={archive.error ? errorMessage(archive.error) : null} />
    </section>
  );
}
