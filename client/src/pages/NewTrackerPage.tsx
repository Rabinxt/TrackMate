import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Sparkles } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { AiLimitNotice, useAiLimit } from '@/components/ai/AiLimitNotice';
import { DraftsList } from '@/components/ai/DraftsList';
import { GenerationProgress } from '@/components/ai/GenerationProgress';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input, Textarea } from '@/components/ui/field';
import { Card } from '@/components/ui/primitives';
import {
  aiUnavailable,
  OPEN_PROPOSALS_KEY,
  proposalKey,
  useGeneration,
} from '@/hooks/useGeneration';
import { errorMessage } from '@/lib/errors';
import { aiApi } from '@/services/api/ai';
import { ApiError } from '@/services/api/client';

const isQuota = (err: unknown) => err instanceof ApiError && err.code === 'AI_QUOTA_EXCEEDED';

/** Example prompts: the six PROJECT_PLAN §21 scenarios. */
export const EXAMPLE_PROMPTS = [
  'I want to learn cybersecurity from zero. I can study one hour every day. Create a six-month learning roadmap with practical exercises, weekly milestones and daily tasks.',
  'I want to build a 3D open-world game in Unreal Engine. I am working alone and can spend two hours per day. Create a realistic six-month development tracker.',
  'I want to read for 30 minutes every day and track my consistency for 90 days.',
  'I have four months to prepare for IELTS. Create a study tracker covering reading, listening, speaking and writing. I can study one hour daily.',
  'I want to save AUD 5,000 in ten months. Track my contributions and remaining target.',
  'I want to track my game development daily. I want to record development hours, features completed, bugs fixed and what I plan to do tomorrow.',
];

/**
 * Prompt → (questions) → the outline and first tasks build on the server while the draft page shows
 * the steps. `?proposal=<id>` resumes a plan waiting for answers; a prompt can be passed in the
 * navigation state (from the overview's quick start).
 */
export function NewTrackerPage() {
  const gen = useGeneration();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const location = useLocation();
  const [params] = useSearchParams();
  const initialPrompt = (location.state as { prompt?: unknown } | null)?.prompt;
  const [prompt, setPrompt] = useState(typeof initialPrompt === 'string' ? initialPrompt : '');
  const [showOptions, setShowOptions] = useState(false);
  const [resumeError, setResumeError] = useState<unknown>(null);
  const busy = gen.step === 'understanding';
  const planLimit = useAiLimit('generation');
  const resumeId = params.get('proposal');
  const { resume } = gen;

  useEffect(() => {
    if (!resumeId) return;
    aiApi.proposal(resumeId).then(resume, setResumeError);
  }, [resumeId, resume]);

  const goToPreview = (p: { id: string } | null) => {
    if (!p) return;
    qc.setQueryData(proposalKey(p.id), p);
    void qc.invalidateQueries({ queryKey: OPEN_PROPOSALS_KEY });
    navigate(`/app/new/${p.id}`);
  };

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const weeks = Number(f.get('durationWeeks') || 0);
    const minutes = Number(f.get('minutesPerDay') || 0);
    goToPreview(
      await gen.start({
        prompt: prompt.trim(),
        options: {
          ...(weeks ? { durationWeeks: weeks } : {}),
          ...(minutes ? { minutesPerDay: minutes } : {}),
        },
      }),
    );
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        to="/app"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Back
      </Link>
      <FormError message={resumeError ? errorMessage(resumeError) : null} />
      <div className="space-y-1">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Sparkles className="size-5 text-primary" /> Create a tracker with AI
        </h1>
        <p className="text-muted-foreground">
          Describe what you want to achieve. You'll review and edit the plan before anything is
          saved.
        </p>
      </div>

      {gen.step === 'clarifying' && gen.proposal ? (
        <ClarifyForm
          questions={gen.proposal.questions}
          onSubmit={async (a) => goToPreview(await gen.answer(a))}
        />
      ) : (
        <form onSubmit={onSubmit} className="space-y-4 rounded-lg border bg-card p-4">
          <label htmlFor="prompt" className="sr-only">
            Your goal
          </label>
          <Textarea
            id="prompt"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={5}
            disabled={busy}
            placeholder="What would you like to achieve? Describe your goal, available time and deadline..."
            className="resize-y bg-background p-3"
          />
          <div className="flex flex-wrap gap-2" aria-label="Example prompts">
            {EXAMPLE_PROMPTS.map((p) => (
              <button
                key={p}
                type="button"
                disabled={busy}
                onClick={() => setPrompt(p)}
                className="max-w-full truncate rounded-sm border border-line px-3 py-1 text-sm hover:bg-muted"
                title={p}
              >
                {p.slice(0, 48)}…
              </button>
            ))}
          </div>
          <button
            type="button"
            className="text-sm text-primary hover:underline"
            onClick={() => setShowOptions((v) => !v)}
          >
            {showOptions ? 'Hide options' : 'Optional: duration and time per day'}
          </button>
          {showOptions && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Duration (weeks)" htmlFor="durationWeeks">
                <Input
                  id="durationWeeks"
                  name="durationWeeks"
                  type="number"
                  min={1}
                  max={104}
                  disabled={busy}
                />
              </Field>
              <Field label="Minutes per day" htmlFor="minutesPerDay">
                <Input
                  id="minutesPerDay"
                  name="minutesPerDay"
                  type="number"
                  min={5}
                  max={720}
                  disabled={busy}
                />
              </Field>
            </div>
          )}
          <AiLimitNotice kind="generation" />
          <Button type="submit" disabled={busy || planLimit.blocked || prompt.trim().length < 3}>
            <Sparkles /> Generate plan
          </Button>
        </form>
      )}

      {busy && <GenerationProgress step="understanding" />}

      {gen.step === 'error' && (
        <div className="space-y-3">
          <FormError message={errorMessage(gen.error)} />
          <div className="flex flex-wrap gap-2">
            {gen.canRetry && !isQuota(gen.error) && (
              <Button variant="outline" onClick={async () => goToPreview(await gen.retry())}>
                Try again
              </Button>
            )}
            <Button asChild variant={aiUnavailable(gen.error) ? 'default' : 'ghost'}>
              <Link to="/app/trackers?create=manual">Create the tracker manually instead</Link>
            </Button>
          </div>
        </div>
      )}

      {!busy && gen.step !== 'clarifying' && (
        <Card className="p-4">
          <DraftsList />
        </Card>
      )}
    </div>
  );
}

function ClarifyForm({
  questions,
  onSubmit,
}: {
  questions: { id: string; text: string; suggestions: string[] }[];
  onSubmit: (answers: { questionId: string; answer: string }[]) => void;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const complete = questions.every((q) => (answers[q.id] ?? '').trim());
  return (
    <form
      className="space-y-4 rounded-md border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(questions.map((q) => ({ questionId: q.id, answer: answers[q.id]!.trim() })));
      }}
    >
      <p className="text-sm text-muted-foreground">A quick question before planning:</p>
      {questions.map((q) => (
        <div key={q.id} className="space-y-2">
          <label htmlFor={`q-${q.id}`} className="text-sm font-medium">
            {q.text}
          </label>
          <div className="flex flex-wrap gap-2">
            {q.suggestions.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setAnswers((a) => ({ ...a, [q.id]: s }))}
                className={`rounded-sm border px-3 py-1 text-sm font-bold ${answers[q.id] === s ? 'border-foreground bg-foreground text-background' : 'border-line hover:bg-muted'}`}
              >
                {s}
              </button>
            ))}
          </div>
          <Input
            id={`q-${q.id}`}
            value={answers[q.id] ?? ''}
            onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
            placeholder="Or type your own answer"
          />
        </div>
      ))}
      <Button type="submit" disabled={!complete}>
        Continue
      </Button>
    </form>
  );
}
