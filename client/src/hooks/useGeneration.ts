import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import type { IntakeRequest, Proposal } from '@trackmate/shared';
import { aiApi } from '@/services/api/ai';
import { ApiError } from '@/services/api/client';

export type GenerationStep = 'idle' | 'understanding' | 'clarifying' | 'error';

export const proposalKey = (id: string) => ['proposal', id] as const;
export const OPEN_PROPOSALS_KEY = ['proposals', 'open'] as const;
const POLL_MS = 1500;

/**
 * The first AI step (ARCHITECTURE §5.3): intake → optional questions. After that the outline and
 * first tasks run on the server (`aiApi.generate`), so the user can leave and come back; the
 * draft page follows progress with `useProposal`.
 */
export function useGeneration() {
  const qc = useQueryClient();
  const [step, setStep] = useState<GenerationStep>('idle');
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [lastInput, setLastInput] = useState<(Partial<IntakeRequest> & { prompt: string }) | null>(
    null,
  );

  async function launch(p: Proposal): Promise<Proposal | null> {
    setProposal(p);
    if (p.status === 'clarifying') {
      setStep('clarifying');
      return null;
    }
    const started = await aiApi.generate(p.id);
    setStep('idle');
    return started;
  }

  async function run(fn: () => Promise<Proposal>): Promise<Proposal | null> {
    setError(null);
    setStep('understanding');
    try {
      return await launch(await fn());
    } catch (err) {
      setError(err as Error);
      setStep('error');
      return null;
    } finally {
      void qc.invalidateQueries({ queryKey: ['ai-usage'] });
    }
  }

  const start = (input: Partial<IntakeRequest> & { prompt: string }) => {
    setLastInput(input);
    return run(() => aiApi.intake(input));
  };
  const answer = (answers: { questionId: string; answer: string }[]) =>
    proposal
      ? run(() => aiApi.intake({ prompt: proposal.prompt, proposalId: proposal.id, answers }))
      : Promise.resolve(null);
  /** Resume a plan that is waiting for answers (from the drafts list). */
  const resume = useCallback((p: Proposal) => {
    setProposal(p);
    setStep(p.status === 'clarifying' ? 'clarifying' : 'idle');
  }, []);
  const retry = () =>
    proposal && proposal.status !== 'clarifying'
      ? run(async () => proposal)
      : lastInput
        ? start(lastInput)
        : Promise.resolve(null);
  const canRetry = (!!proposal && proposal.status !== 'clarifying') || !!lastInput;

  return {
    step,
    proposal,
    error,
    start,
    answer,
    resume,
    retry,
    canRetry,
    reset: () => (setStep('idle'), setProposal(null), setError(null)),
  };
}

/** A proposal, polled while its generation runs on the server. */
export function useProposal(id: string) {
  return useQuery({
    queryKey: proposalKey(id),
    queryFn: () => aiApi.proposal(id),
    staleTime: Infinity,
    refetchInterval: (q) => (q.state.data?.generation.state === 'running' ? POLL_MS : false),
  });
}

export function useOpenProposals() {
  return useQuery({
    queryKey: OPEN_PROPOSALS_KEY,
    queryFn: aiApi.openProposals,
    refetchInterval: (q) =>
      q.state.data?.some((p) => p.generation.state === 'running') ? 3000 : false,
  });
}

/** True when the AI can't help right now and manual creation should be offered prominently. */
export function aiUnavailable(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    ['AI_UNAVAILABLE', 'AI_QUOTA_EXCEEDED', 'NETWORK_ERROR'].includes(err.code)
  );
}
