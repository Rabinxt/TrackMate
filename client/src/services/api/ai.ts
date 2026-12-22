import {
  AiUsageSummarySchema,
  ProposalSchema,
  ProposalSummarySchema,
  TrackerSchema,
  type IntakeRequest,
  type NewTrackerDraft,
} from '@trackmate/shared';
import { z } from 'zod';
import { apiRequest } from './client';

export const aiApi = {
  intake: (body: Partial<IntakeRequest> & { prompt: string }) =>
    apiRequest('/ai/intake', ProposalSchema, { method: 'POST', body }),
  proposal: (id: string) => apiRequest(`/ai/proposals/${id}`, ProposalSchema),
  openProposals: () => apiRequest('/ai/proposals', z.array(ProposalSummarySchema)),
  /** Starts (or joins) the server-side outline + first tasks; poll `proposal` for progress. */
  generate: (id: string) =>
    apiRequest(`/ai/proposals/${id}/generate`, ProposalSchema, { method: 'POST', body: {} }),
  outline: (id: string, instruction?: string) =>
    apiRequest(`/ai/proposals/${id}/outline`, ProposalSchema, {
      method: 'POST',
      body: instruction ? { instruction } : {},
    }),
  tasks: (id: string) =>
    apiRequest(`/ai/proposals/${id}/tasks`, ProposalSchema, { method: 'POST', body: {} }),
  regenerateMilestone: (id: string, ref: string, instruction?: string) =>
    apiRequest(
      `/ai/proposals/${id}/milestones/${encodeURIComponent(ref)}/regenerate`,
      ProposalSchema,
      {
        method: 'POST',
        body: instruction ? { instruction } : {},
      },
    ),
  patch: (id: string, draft: NewTrackerDraft, revision: number) =>
    apiRequest(`/ai/proposals/${id}`, ProposalSchema, {
      method: 'PATCH',
      body: { draft, revision },
    }),
  reject: (id: string) =>
    apiRequest(`/ai/proposals/${id}/reject`, z.undefined(), { method: 'POST', body: {} }),
  save: (proposalId: string, revision: number, draft: NewTrackerDraft) =>
    apiRequest('/trackers/from-proposal', TrackerSchema, {
      method: 'POST',
      body: { proposalId, revision, draft },
    }),
  usage: () => apiRequest('/me/ai-usage', AiUsageSummarySchema),
};
