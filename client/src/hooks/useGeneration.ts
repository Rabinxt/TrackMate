import { useState } from 'react';
import type { IntakeRequest, Proposal } from '@trackmate/shared';
import { aiApi } from '@/services/api/ai';
import { ApiError } from '@/services/api/client';

export type GenerationStep =
  'idle' | 'understanding' | 'clarifying' | 'outlining' | 'planning' | 'done' | 'error';

/**
 * Orchestrates the short AI steps (ARCHITECTURE §5.3): intake → (questions) → outline → first tasks.
 * Each step is its own request so the UI can show progress and no request is long.
 */
export function useGeneration() {
  const [step, setStep] = useState<GenerationStep>('idle');
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [lastInput, setLastInput] = useState<(Partial<IntakeRequest> & { prompt: string }) | null>(
    null,
  );

  async function continueToPlan(p: Proposal): Promise<Proposal | null> {
    try {
      // Resume where it stopped: an existing outline is never regenerated (it costs a generation).
      let next = p;
      if (!next.draft) {
        setStep('outlining');
        next = await aiApi.outline(p.id);
        setProposal(next);
      }
      if (next.needsTasks) {
        setStep('planning');
        next = await aiApi.tasks(next.id);
        setProposal(next);
      }
      setStep('done');
      return next;
    } catch (err) {
      setError(err as Error);
      setStep('error');
      return null;
    }
  }

  async function start(
    input: Partial<IntakeRequest> & { prompt: string },
  ): Promise<Proposal | null> {
    setError(null);
    setLastInput(input);
    setStep('understanding');
    try {
      const p = await aiApi.intake(input);
      setProposal(p);
      if (p.status === 'clarifying') {
        setStep('clarifying');
        return null;
      }
      return continueToPlan(p);
    } catch (err) {
      setError(err as Error);
      setStep('error');
      return null;
    }
  }

  async function answer(
    answers: { questionId: string; answer: string }[],
  ): Promise<Proposal | null> {
    if (!proposal) return null;
    setError(null);
    setStep('understanding');
    try {
      const p = await aiApi.intake({ prompt: proposal.prompt, proposalId: proposal.id, answers });
      setProposal(p);
      return continueToPlan(p);
    } catch (err) {
      setError(err as Error);
      setStep('error');
      return null;
    }
  }

  /** Retry after an error from where it stopped. */
  async function retry(): Promise<Proposal | null> {
    if (proposal && proposal.status !== 'clarifying') return continueToPlan(proposal);
    if (!proposal && lastInput) return start(lastInput); // the first step itself failed
    return null;
  }

  const canRetry = (!!proposal && proposal.status !== 'clarifying') || (!proposal && !!lastInput);

  return {
    step,
    proposal,
    error,
    start,
    answer,
    retry,
    canRetry,
    reset: () => (setStep('idle'), setProposal(null), setError(null)),
  };
}

/** True when the AI can't help right now and manual creation should be offered prominently. */
export function aiUnavailable(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    ['AI_UNAVAILABLE', 'AI_QUOTA_EXCEEDED', 'NETWORK_ERROR'].includes(err.code)
  );
}
