/**
 * AI assistant for one tracker (Phase 7): read-only help (weekly review, next steps, explain a
 * task, review questions; anyone who can see the tracker) and "Change the plan" proposals
 * (editors), reviewed side by side before anything is applied.
 */
import type {
  AssistKind,
  AssistResult,
  Milestone,
  ModificationProposal,
  ModifyPreset,
  Task,
} from '@trackmate/shared';
import { Lightbulb, LoaderCircle, Sparkles, Wand2 } from 'lucide-react';
import { useState } from 'react';
import { useSlow } from '@/components/ai/GenerationProgress';
import { AiLimitNotice, useAiLimit } from '@/components/ai/AiLimitNotice';
import { ModificationReview } from '@/components/ai/ModificationReview';
import { Button } from '@/components/ui/button';
import { useNotify, useToast } from '@/components/ui/feedback';
import { Field, FormError, Select, Textarea } from '@/components/ui/field';
import { Card } from '@/components/ui/primitives';
import { useAssist, useModification } from '@/hooks/useAssistant';
import { useNoteMutations } from '@/hooks/usePlanning';
import { errorMessage } from '@/lib/errors';
import { ApiError } from '@/services/api/client';
import { Markdown } from '@/utils/markdown';

function Busy({ label, active }: { label: string; active: boolean }) {
  const slow = useSlow(active);
  if (!active) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 text-sm">
      <LoaderCircle className="size-4 animate-spin text-primary" aria-hidden />
      {label}
      {slow && <span className="text-muted-foreground">Still working, Google's AI is busy.</span>}
    </div>
  );
}

/** One assist answer, with "Save as note" for editors. */
export function AssistResultCard({
  result,
  trackerId,
  canEdit,
  taskId,
}: {
  result: AssistResult;
  trackerId: string;
  canEdit: boolean;
  taskId?: string;
}) {
  const { create } = useNoteMutations(trackerId);
  const notify = useNotify();
  const [saved, setSaved] = useState(false);
  const content = `${result.markdown}${result.items.length ? `\n\n${result.items.map((i) => `- ${i}`).join('\n')}` : ''}`;
  return (
    <section aria-label={`AI answer: ${result.title}`}>
      <Card className="space-y-3 p-4">
        <h3 className="flex items-center gap-2 font-medium">
          <Lightbulb className="size-4 text-primary" aria-hidden /> {result.title}
        </h3>
        <Markdown source={result.markdown} />
        {result.items.length > 0 && (
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            {result.items.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ol>
        )}
        <p className="text-xs text-muted-foreground">Suggested by AI. Check anything important.</p>
        {canEdit && (
          <Button
            size="sm"
            variant="outline"
            disabled={create.isPending || saved}
            onClick={() =>
              void notify(
                create.mutateAsync({ title: result.title, content, ...(taskId ? { taskId } : {}) }),
                'Saved as a note',
              ).then(
                () => setSaved(true),
                () => undefined,
              )
            }
          >
            {saved ? 'Saved as a note' : 'Save as note'}
          </Button>
        )}
      </Card>
    </section>
  );
}

const ASKS: { kind: AssistKind; label: string }[] = [
  { kind: 'weekly_review', label: 'Weekly review' },
  { kind: 'next_steps', label: 'What should I do next?' },
  { kind: 'explain_task', label: 'Explain a task' },
  { kind: 'review_questions', label: 'Review questions' },
];
const PRESETS: { preset: ModifyPreset; label: string; hint: string }[] = [
  {
    preset: 'recover_missed',
    label: 'Recover missed days',
    hint: 'Reschedule overdue tasks into the coming days',
  },
  { preset: 'simplify', label: 'Simplify', hint: 'Lighter, shorter sessions' },
  { preset: 'harder', label: 'Make it harder', hint: 'Deeper practice and stretch tasks' },
];

export function AssistantPanel({
  trackerId,
  tasks,
  milestones,
  canEdit,
}: {
  trackerId: string;
  tasks: Task[];
  milestones: Milestone[];
  canEdit: boolean;
}) {
  const assist = useAssist(trackerId);
  const { generate, apply, reject } = useModification(trackerId);
  const requestLimit = useAiLimit('request');
  const planLimit = useAiLimit('generation');
  const toast = useToast();
  const [kind, setKind] = useState<AssistKind>('weekly_review');
  const [taskId, setTaskId] = useState('');
  const [milestoneId, setMilestoneId] = useState('');
  const [question, setQuestion] = useState('');
  const [includeNotes, setIncludeNotes] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [scope, setScope] = useState('');
  const [proposal, setProposal] = useState<ModificationProposal | null>(null);
  const openTasks = tasks.filter((t) => t.status !== 'completed' && t.status !== 'skipped');
  const needsTask = kind === 'explain_task';
  const needsTarget = kind === 'review_questions';

  const ask = () =>
    assist.mutate({
      kind,
      ...(taskId && (needsTask || needsTarget) ? { taskId } : {}),
      ...(milestoneId && needsTarget && !taskId ? { milestoneId } : {}),
      ...(question.trim() ? { question: question.trim() } : {}),
      includeNotes,
    });
  const propose = (preset: ModifyPreset) =>
    generate.mutate(
      {
        preset,
        ...(preset === 'custom'
          ? { instruction: instruction.trim() }
          : instruction.trim()
            ? { instruction: instruction.trim() }
            : {}),
        ...(scope ? { milestoneId: scope } : {}),
        includeNotes,
      },
      { onSuccess: setProposal },
    );
  const stale = apply.error instanceof ApiError && apply.error.code === 'PROPOSAL_STALE';

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <section aria-labelledby="ask-heading" className="space-y-4">
        <h2 id="ask-heading" className="flex items-center gap-2 font-medium">
          <Sparkles className="size-4 text-primary" aria-hidden /> Ask for help
        </h2>
        <Card className="space-y-3 p-4">
          <Field label="What do you need?" htmlFor="assist-kind">
            <Select
              id="assist-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as AssistKind)}
            >
              {ASKS.map((a) => (
                <option key={a.kind} value={a.kind}>
                  {a.label}
                </option>
              ))}
            </Select>
          </Field>
          {(needsTask || needsTarget) && (
            <Field
              label={needsTask ? 'Task' : 'Task (or choose a milestone below)'}
              htmlFor="assist-task"
            >
              <Select id="assist-task" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
                <option value="">{needsTask ? 'Choose a task' : 'No task'}</option>
                {tasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {needsTarget && !taskId && (
            <Field label="Milestone" htmlFor="assist-milestone">
              <Select
                id="assist-milestone"
                value={milestoneId}
                onChange={(e) => setMilestoneId(e.target.value)}
              >
                <option value="">Choose a milestone</option>
                {milestones.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Anything specific? (optional)" htmlFor="assist-question">
            <Textarea
              id="assist-question"
              value={question}
              maxLength={500}
              className="min-h-16"
              onChange={(e) => setQuestion(e.target.value)}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={includeNotes}
              onChange={(e) => setIncludeNotes(e.target.checked)}
            />
            Include my notes (sent to the AI for this request only)
          </label>
          <AiLimitNotice kind="request" />
          <Button
            onClick={ask}
            disabled={
              assist.isPending ||
              requestLimit.blocked ||
              (needsTask && !taskId) ||
              (needsTarget && !taskId && !milestoneId)
            }
          >
            <Sparkles /> Ask
          </Button>
          <Busy label="Thinking…" active={assist.isPending} />
          <FormError message={assist.error ? errorMessage(assist.error) : null} />
        </Card>
        {assist.data && !assist.isPending && (
          <AssistResultCard
            result={assist.data}
            trackerId={trackerId}
            canEdit={canEdit}
            {...(taskId && (needsTask || needsTarget) ? { taskId } : {})}
          />
        )}
      </section>

      <section aria-labelledby="change-heading" className="space-y-4">
        <h2 id="change-heading" className="flex items-center gap-2 font-medium">
          <Wand2 className="size-4 text-primary" aria-hidden /> Change the plan
        </h2>
        {!canEdit ? (
          <p className="text-sm text-muted-foreground">Only editors can change this plan.</p>
        ) : proposal ? (
          <ModificationReview
            proposal={proposal}
            canApply
            applying={apply.isPending}
            error={
              apply.error
                ? stale
                  ? 'The plan changed since these suggestions were made. Discard them and ask again.'
                  : errorMessage(apply.error)
                : null
            }
            onApply={(ids) =>
              apply.mutate(
                { id: proposal.id, accepted: ids },
                {
                  onSuccess: (r) => {
                    toast({ title: `Applied ${r.applied} change${r.applied === 1 ? '' : 's'}` });
                    setProposal(null);
                    apply.reset();
                  },
                },
              )
            }
            onDiscard={() => {
              if (proposal.status === 'ready') reject.mutate(proposal.id);
              setProposal(null);
              apply.reset();
            }}
          />
        ) : (
          <Card className="space-y-3 p-4">
            <p className="text-sm text-muted-foreground">
              The AI suggests changes; you review each one side by side and choose what to apply.
              Completed work is never changed.
            </p>
            <div className="grid gap-2 sm:grid-cols-3">
              {PRESETS.map((p) => (
                <Button
                  key={p.preset}
                  variant="outline"
                  className="h-auto flex-col items-start gap-0.5 whitespace-normal py-2 text-left"
                  disabled={generate.isPending || planLimit.blocked}
                  onClick={() => propose(p.preset)}
                >
                  <span>{p.label}</span>
                  <span className="text-xs font-normal text-muted-foreground">{p.hint}</span>
                </Button>
              ))}
            </div>
            <Field label="Or describe the change" htmlFor="modify-instruction">
              <Textarea
                id="modify-instruction"
                value={instruction}
                maxLength={1000}
                className="min-h-16"
                placeholder="e.g. I'm away next weekend; move those tasks to the week after."
                onChange={(e) => setInstruction(e.target.value)}
              />
            </Field>
            {milestones.length > 0 && (
              <Field label="Only this milestone (optional)" htmlFor="modify-scope">
                <Select id="modify-scope" value={scope} onChange={(e) => setScope(e.target.value)}>
                  <option value="">Whole plan</option>
                  {milestones.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <AiLimitNotice kind="generation" />
            <Button
              onClick={() => propose('custom')}
              disabled={generate.isPending || planLimit.blocked || instruction.trim().length < 3}
            >
              <Wand2 /> Suggest changes
            </Button>
            <Busy label="Preparing suggestions…" active={generate.isPending} />
            <FormError message={generate.error ? errorMessage(generate.error) : null} />
            {openTasks.length === 0 && (
              <p className="text-xs text-muted-foreground">
                There are no open tasks to change yet.
              </p>
            )}
          </Card>
        )}
      </section>
    </div>
  );
}
