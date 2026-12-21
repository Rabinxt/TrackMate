import { z } from 'zod';

export const HealthSchema = z.object({
  status: z.literal('ok'),
  version: z.string(),
  uptimeSeconds: z.number().nonnegative(),
  time: z.iso.datetime(),
});
export type Health = z.infer<typeof HealthSchema>;

export const ReadinessSchema = z.object({
  status: z.literal('ready'),
  db: z.object({
    ok: z.literal(true),
    replicaSet: z.boolean(),
    latencyMs: z.number().nonnegative(),
  }),
  ai: z.object({
    provider: z.enum(['gemini', 'fake']),
    configured: z.boolean(),
  }),
});
export type Readiness = z.infer<typeof ReadinessSchema>;
