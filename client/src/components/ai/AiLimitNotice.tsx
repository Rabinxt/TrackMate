/**
 * Daily AI limits (rolling 24 hours): a clear notice with when the next use is available, in the
 * user's timezone, shown before they hit the limit rather than after.
 */
import { useQuery } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import { useMe } from '@/hooks/useAuth';
import { aiApi } from '@/services/api/ai';
import { formatLocalTime } from '@/utils/time';

export const AI_USAGE_KEY = ['ai-usage'] as const;
export const useAiUsage = () =>
  useQuery({ queryKey: AI_USAGE_KEY, queryFn: aiApi.usage, staleTime: 15_000 });

export type AiLimitKind = 'generation' | 'request';

/** Whether the user is at a limit, and when it frees up. */
export function useAiLimit(kind: AiLimitKind): { blocked: boolean; resetsAt: string | null } {
  const usage = useAiUsage();
  const u = usage.data;
  if (!u) return { blocked: false, resetsAt: null };
  const requestsOut = u.requests.used >= u.requests.limit;
  const generationsOut = kind === 'generation' && u.generations.used >= u.generations.limit;
  const resetsAt = generationsOut
    ? u.generations.resetsAt
    : requestsOut
      ? u.requests.resetsAt
      : null;
  return { blocked: requestsOut || generationsOut, resetsAt };
}

export function AiLimitNotice({ kind }: { kind: AiLimitKind }) {
  const me = useMe();
  const usage = useAiUsage();
  const { blocked, resetsAt } = useAiLimit(kind);
  if (!blocked || !usage.data) return null;
  const u = usage.data;
  const what =
    kind === 'generation' && u.generations.used >= u.generations.limit
      ? `all ${u.generations.limit} AI plans and plan changes`
      : `all ${u.requests.limit} AI requests`;
  const tz = me.data?.timezone ?? 'UTC';
  return (
    <div
      role="status"
      className="flex items-start gap-2 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
    >
      <Clock className="mt-0.5 size-4 shrink-0 text-warning-strong" aria-hidden />
      <p>
        You've used {what} for the last 24 hours.{' '}
        {resetsAt ? (
          <>
            The next one is available at <strong>{formatLocalTime(resetsAt, tz)}</strong> (
            {tz.replace(/_/g, ' ')} time).
          </>
        ) : (
          'It frees up as earlier uses pass 24 hours.'
        )}{' '}
        Everything else keeps working.
      </p>
    </div>
  );
}
