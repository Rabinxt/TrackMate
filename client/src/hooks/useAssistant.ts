import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AssistRequest, ModifyRequest } from '@trackmate/shared';
import { assistantApi } from '@/services/api/assistant';
import { useInvalidateTracker } from './useTrackers';

export function useAssist(trackerId: string) {
  return useMutation({
    mutationFn: (body: Partial<AssistRequest> & Pick<AssistRequest, 'kind'>) =>
      assistantApi.assist(trackerId, body),
  });
}

export function useModification(trackerId: string) {
  const invalidate = useInvalidateTracker();
  const qc = useQueryClient();
  return {
    generate: useMutation({
      mutationFn: (body: Partial<ModifyRequest> & Pick<ModifyRequest, 'preset'>) =>
        assistantApi.modify(trackerId, body),
    }),
    apply: useMutation({
      mutationFn: (v: { id: string; accepted: string[] }) => assistantApi.apply(v.id, v.accepted),
      onSuccess: () =>
        Promise.all([invalidate(trackerId), qc.invalidateQueries({ queryKey: ['activity'] })]),
    }),
    reject: useMutation({ mutationFn: assistantApi.reject }),
  };
}
