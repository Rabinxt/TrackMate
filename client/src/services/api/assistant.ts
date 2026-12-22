import {
  AssistResultSchema,
  ModificationAppliedSchema,
  ModificationProposalSchema,
  type AssistRequest,
  type ModifyRequest,
} from '@trackmate/shared';
import { z } from 'zod';
import { apiRequest } from './client';

/** Phase 7: read-only assists and plan modification proposals. */
export const assistantApi = {
  assist: (trackerId: string, body: Partial<AssistRequest> & Pick<AssistRequest, 'kind'>) =>
    apiRequest(`/trackers/${trackerId}/ai/assist`, AssistResultSchema, { method: 'POST', body }),
  modify: (trackerId: string, body: Partial<ModifyRequest> & Pick<ModifyRequest, 'preset'>) =>
    apiRequest(`/trackers/${trackerId}/ai/modify`, ModificationProposalSchema, {
      method: 'POST',
      body,
    }),
  apply: (id: string, acceptedOperationIds: string[]) =>
    apiRequest(`/ai/modifications/${id}/apply`, ModificationAppliedSchema, {
      method: 'POST',
      body: { acceptedOperationIds },
    }),
  reject: (id: string) =>
    apiRequest(`/ai/modifications/${id}/reject`, z.undefined(), { method: 'POST', body: {} }),
};
