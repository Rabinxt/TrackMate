/** Task list, add-task form and the task drawer (Phase 6). */
import {
  PRIORITIES,
  TASK_STATUSES,
  type Milestone,
  type Priority,
  type Task,
  type TaskStatus,
} from '@trackmate/shared';
import { CalendarClock, Clock, Trash2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { AssistResultCard } from '@/components/ai/AssistantPanel';
import { useSlow } from '@/components/ai/GenerationProgress';
import { NoteItem } from '@/components/notes/NotesPanel';
import { useAssist } from '@/hooks/useAssistant';
import { Button } from '@/components/ui/button';
import { useConfirm, useNotify, useToast } from '@/components/ui/feedback';
import { Field, FormError, Input, Select, Textarea } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { Badge, Card } from '@/components/ui/primitives';
import { useAllNotes, useNoteMutations } from '@/hooks/usePlanning';
import { useCreateTask, useDeleteTask, useToggleTask, useUpdateTask } from '@/hooks/useTrackers';
import { errorMessage, fieldErrors } from '@/lib/errors';
import { useMotionPresets } from '@/lib/motion';
import { cn } from '@/lib/utils';
import { formatDay } from '@/utils/time';

export const STATUS_LABEL: Record<TaskStatus, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  completed: 'Completed',
  skipped: 'Skipped',
  blocked: 'Blocked',
};
const PRIORITY_VARIANT: Record<Priority, 'default' | 'primary' | 'warning' | 'destructive'> = {
  low: 'default',
  medium: 'primary',
  high: 'warning',
  critical: 'destructive',
};
const isOpen = (t: Task) => t.status !== 'completed' && t.status !== 'skipped';

export function TaskList({
  tasks,
  trackerId,
  canEdit,
  today,
  empty = 'No tasks yet.',
}: {
  tasks: Task[];
  trackerId: string;
  canEdit: boolean;
  /** For "overdue" badges (the user's today). */
  today: string | null;
  empty?: string;
}) {
  const toggle = useToggleTask(trackerId);
  const remove = useDeleteTask(trackerId);
  const confirm = useConfirm();
  const notify = useNotify();
  const { reduce, panel, layout } = useMotionPresets();
  return (
    <>
      <FormError message={errorMessage(toggle.error ?? remove.error)} />
      {/* List and empty message take turns, so the last task leaves visibly. */}
      <AnimatePresence initial={false} mode="wait">
        {tasks.length === 0 ? (
          <motion.p
            key="empty"
            className="text-muted-foreground"
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={panel}
          >
            {empty}
          </motion.p>
        ) : (
          <motion.div key="list" exit={{ opacity: 0, x: 32 }} transition={panel}>
            <Card>
              <ul className="divide-y">
                {/* A task that leaves the list (completed under "Open", deleted) slides out and the
              rows close up; reorders move with the layout spring. */}
                <AnimatePresence initial={false}>
                  {tasks.map((t) => {
                    const done = t.status === 'completed';
                    const overdue = !!today && !!t.dueDate && t.dueDate < today && isOpen(t);
                    const dueToday = !!today && t.dueDate === today && isOpen(t);
                    return (
                      <motion.li
                        key={t.id}
                        layout={reduce ? false : 'position'}
                        exit={{ opacity: 0, x: 32 }}
                        transition={{ default: panel, layout }}
                        className="flex items-center gap-4 px-4 py-3"
                      >
                        <input
                          type="checkbox"
                          className="size-5 shrink-0 accent-[var(--color-primary)]"
                          checked={done}
                          disabled={!canEdit}
                          onChange={() =>
                            void notify(
                              toggle.mutateAsync(t),
                              done ? null : 'Task completed',
                              t.title,
                            )
                          }
                          aria-label={done ? `Reopen ${t.title}` : `Complete ${t.title}`}
                        />
                        <Link
                          to={`/app/trackers/${trackerId}/tasks/${t.id}`}
                          className={cn(
                            'min-w-0 flex-1 truncate font-bold hover:underline',
                            done && 'text-muted-foreground line-through',
                          )}
                        >
                          {t.title}
                        </Link>
                        {t.status !== 'not_started' && t.status !== 'completed' && (
                          <Badge className="hidden sm:inline-flex">{STATUS_LABEL[t.status]}</Badge>
                        )}
                        {(t.priority === 'high' || t.priority === 'critical') && (
                          <Badge
                            variant={PRIORITY_VARIANT[t.priority]}
                            className="hidden sm:inline-flex"
                          >
                            {t.priority}
                          </Badge>
                        )}
                        {t.dueDate &&
                          (dueToday ? (
                            <span className="shrink-0 rounded-sm bg-signal px-2 py-0.5 font-display text-sm font-bold text-signal-foreground">
                              Today
                            </span>
                          ) : (
                            <span
                              className={cn(
                                'shrink-0 text-sm',
                                overdue
                                  ? 'font-bold text-destructive-strong'
                                  : 'text-muted-foreground',
                              )}
                            >
                              {overdue
                                ? `Overdue since ${formatDay(t.dueDate)}`
                                : formatDay(t.dueDate)}
                            </span>
                          ))}
                        {canEdit && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8 shrink-0"
                            aria-label={`Delete ${t.title}`}
                            onClick={async () => {
                              if (
                                await confirm({
                                  title: `Delete "${t.title}"?`,
                                  description: 'It is removed from the plan and from progress.',
                                  confirmLabel: 'Delete',
                                  destructive: true,
                                })
                              )
                                void notify(remove.mutateAsync(t.id), 'Task deleted');
                            }}
                          >
                            <Trash2 />
                          </Button>
                        )}
                      </motion.li>
                    );
                  })}
                </AnimatePresence>
              </ul>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

export function AddTaskForm({
  trackerId,
  milestones,
}: {
  trackerId: string;
  milestones: Milestone[];
}) {
  const create = useCreateTask(trackerId);
  const toast = useToast();
  const [key, setKey] = useState(0);
  const err = fieldErrors(create.error);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const dueDate = String(f.get('dueDate') ?? '');
    const milestoneId = String(f.get('milestoneId') ?? '');
    create.mutate(
      {
        title: String(f.get('title') ?? ''),
        dueDate: dueDate || null,
        milestoneId: milestoneId || null,
      },
      {
        onSuccess: (t) => {
          setKey((k) => k + 1);
          toast({ title: 'Task added', description: t.title });
        },
      },
    );
  };
  return (
    <form
      // Re-mount when milestones change, so a milestone added just now is preselected.
      key={`${key}-${milestones.length}`}
      onSubmit={onSubmit}
      className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-[1fr_12rem_10rem_auto] sm:items-end"
      noValidate
    >
      <Field label="New task" htmlFor="task-title" error={err.title}>
        <Input id="task-title" name="title" placeholder="What needs doing?" />
      </Field>
      <Field label="Milestone" htmlFor="task-milestone" error={err.milestoneId}>
        <Select id="task-milestone" name="milestoneId" defaultValue={milestones.at(-1)?.id ?? ''}>
          <option value="">None</option>
          {milestones.map((m) => (
            <option key={m.id} value={m.id}>
              {m.title}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Due" htmlFor="task-due" error={err.dueDate}>
        <Input id="task-due" name="dueDate" type="date" />
      </Field>
      <Button type="submit" disabled={create.isPending}>
        Add task
      </Button>
      {!Object.keys(err).length && create.error && (
        <div className="sm:col-span-4">
          <FormError message={errorMessage(create.error)} />
        </div>
      )}
    </form>
  );
}

/** Side drawer to view and edit one task, with its notes. Opened from the task's URL. */
export function TaskDrawer({
  task,
  trackerId,
  milestones,
  canEdit,
  onClose,
}: {
  task: Task;
  trackerId: string;
  milestones: Milestone[];
  canEdit: boolean;
  onClose: () => void;
}) {
  const update = useUpdateTask(trackerId);
  const toggle = useToggleTask(trackerId);
  const remove = useDeleteTask(trackerId);
  const confirm = useConfirm();
  const toast = useToast();
  const notify = useNotify();
  const err = fieldErrors(update.error);
  const done = task.status === 'completed';

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const num = (k: string) => {
      const v = String(f.get(k) ?? '').trim();
      return v === '' ? null : Number(v);
    };
    const status = f.get('status') as TaskStatus;
    update.mutate(
      {
        id: task.id,
        body: {
          title: String(f.get('title') ?? ''),
          description: String(f.get('description') ?? ''),
          completionCriteria: String(f.get('completionCriteria') ?? ''),
          priority: f.get('priority') as Priority,
          dueDate: String(f.get('dueDate') ?? '') || null,
          milestoneId: String(f.get('milestoneId') ?? '') || null,
          estimatedMinutes: num('estimatedMinutes'),
          actualMinutes: num('actualMinutes'),
          // Completing goes through "Mark complete" (it records when and by whom).
          ...(status !== 'completed' && status !== task.status ? { status } : {}),
        },
      },
      { onSuccess: () => toast({ title: 'Task saved' }) },
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      side="right"
      title={task.title}
      description={STATUS_LABEL[task.status]}
    >
      <div className="space-y-6">
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={done ? 'outline' : 'default'}
              disabled={toggle.isPending}
              onClick={() =>
                void notify(toggle.mutateAsync(task), done ? 'Task reopened' : 'Task completed')
              }
            >
              {done ? 'Reopen' : 'Mark complete'}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={remove.isPending}
              onClick={async () => {
                if (
                  await confirm({
                    title: `Delete "${task.title}"?`,
                    description: 'It is removed from the plan and from progress.',
                    confirmLabel: 'Delete',
                    destructive: true,
                  })
                )
                  void notify(remove.mutateAsync(task.id), 'Task deleted').then(
                    onClose,
                    () => undefined,
                  );
              }}
            >
              <Trash2 /> Delete
            </Button>
          </div>
        )}
        <FormError message={errorMessage(toggle.error ?? remove.error)} />

        <form key={task.updatedAt} onSubmit={onSubmit} className="space-y-3" noValidate>
          <fieldset disabled={!canEdit} className="space-y-3">
            <Field label="Title" htmlFor="td-title" error={err.title}>
              <Input id="td-title" name="title" defaultValue={task.title} maxLength={200} />
            </Field>
            <Field label="Description" htmlFor="td-description" error={err.description}>
              <Textarea id="td-description" name="description" defaultValue={task.description} />
            </Field>
            <Field label="Done when" htmlFor="td-criteria" error={err.completionCriteria}>
              <Input
                id="td-criteria"
                name="completionCriteria"
                defaultValue={task.completionCriteria}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Status" htmlFor="td-status" error={err.status}>
                <Select id="td-status" name="status" defaultValue={task.status}>
                  {TASK_STATUSES.map((s) => (
                    <option key={s} value={s} disabled={s === 'completed' && !done}>
                      {STATUS_LABEL[s]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Priority" htmlFor="td-priority" error={err.priority}>
                <Select id="td-priority" name="priority" defaultValue={task.priority}>
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p[0]!.toUpperCase() + p.slice(1)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Due" htmlFor="td-due" error={err.dueDate}>
                <Input id="td-due" name="dueDate" type="date" defaultValue={task.dueDate ?? ''} />
              </Field>
              <Field label="Milestone" htmlFor="td-milestone" error={err.milestoneId}>
                <Select id="td-milestone" name="milestoneId" defaultValue={task.milestoneId ?? ''}>
                  <option value="">None</option>
                  {milestones.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Estimate (min)" htmlFor="td-est" error={err.estimatedMinutes}>
                <Input
                  id="td-est"
                  name="estimatedMinutes"
                  type="number"
                  min={0}
                  defaultValue={task.estimatedMinutes ?? ''}
                />
              </Field>
              <Field label="Actual (min)" htmlFor="td-actual" error={err.actualMinutes}>
                <Input
                  id="td-actual"
                  name="actualMinutes"
                  type="number"
                  min={0}
                  defaultValue={task.actualMinutes ?? ''}
                />
              </Field>
            </div>
          </fieldset>
          {!Object.keys(err).length && (
            <FormError message={update.error ? errorMessage(update.error) : null} />
          )}
          {canEdit && (
            <Button type="submit" disabled={update.isPending}>
              {update.isPending ? 'Saving…' : 'Save changes'}
            </Button>
          )}
        </form>

        <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
          {task.completedAt && (
            <div className="flex items-center gap-1">
              <CalendarClock className="size-3" /> Completed{' '}
              {task.completedOn ?? new Date(task.completedAt).toLocaleDateString()}
            </div>
          )}
          {task.resources.length > 0 && (
            <div className="col-span-2">
              <p className="font-medium text-foreground">Resources</p>
              <p>{task.resources.join(' · ')}</p>
            </div>
          )}
          <div className="flex items-center gap-1">
            <Clock className="size-3" /> Updated {new Date(task.updatedAt).toLocaleString()}
          </div>
        </div>

        <TaskAssist task={task} trackerId={trackerId} canEdit={canEdit} />
        <TaskNotes taskId={task.id} trackerId={trackerId} canEdit={canEdit} />
      </div>
    </Modal>
  );
}

function TaskNotes({
  taskId,
  trackerId,
  canEdit,
}: {
  taskId: string;
  trackerId: string;
  canEdit: boolean;
}) {
  const notes = useAllNotes({ trackerId, taskId });
  const { create } = useNoteMutations(trackerId);
  const [content, setContent] = useState('');
  const items = notes.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <section aria-label="Task notes" className="space-y-2 border-t pt-4">
      <h3 className="text-sm font-medium">Notes</h3>
      {items.length === 0 && !notes.isPending && (
        <p className="text-sm text-muted-foreground">No notes on this task yet.</p>
      )}
      <ul className="space-y-2">
        {items.map((n) => (
          <NoteItem key={n.id} note={n} trackerId={trackerId} />
        ))}
      </ul>
      {canEdit && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate({ title: '', content, taskId }, { onSuccess: () => setContent('') });
          }}
        >
          <label htmlFor="task-note" className="sr-only">
            Add a note to this task
          </label>
          <Textarea
            id="task-note"
            value={content}
            maxLength={20_000}
            placeholder="Add a note (markdown works)"
            onChange={(e) => setContent(e.target.value)}
            className="min-h-16"
          />
          <FormError message={create.error ? errorMessage(create.error) : null} />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={!content.trim() || create.isPending}
          >
            Add note
          </Button>
        </form>
      )}
    </section>
  );
}

/** Read-only AI help on this task (Phase 7): explain it or quiz yourself. */
function TaskAssist({
  task,
  trackerId,
  canEdit,
}: {
  task: Task;
  trackerId: string;
  canEdit: boolean;
}) {
  const assist = useAssist(trackerId);
  const slow = useSlow(assist.isPending);
  return (
    <section aria-label="AI help" className="space-y-2 border-t pt-4">
      <h3 className="text-sm font-medium">AI help</h3>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={assist.isPending}
          onClick={() => assist.mutate({ kind: 'explain_task', taskId: task.id })}
        >
          Explain this task
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={assist.isPending}
          onClick={() => assist.mutate({ kind: 'review_questions', taskId: task.id })}
        >
          Review questions
        </Button>
      </div>
      {assist.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Thinking…{slow && " Still working, Google's AI is busy."}
        </p>
      )}
      <FormError message={assist.error ? errorMessage(assist.error) : null} />
      {assist.data && !assist.isPending && (
        <AssistResultCard
          result={assist.data}
          trackerId={trackerId}
          canEdit={canEdit}
          taskId={task.id}
        />
      )}
    </section>
  );
}
