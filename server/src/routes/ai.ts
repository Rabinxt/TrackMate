import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import {
  IntakeRequestSchema,
  ObjectIdStringSchema,
  OutlineRequestSchema,
  ProposalPatchSchema,
  RegenerateMilestoneSchema,
  SaveFromProposalSchema,
} from '@trackmate/shared';
import { actorOf, requireAuth } from '../middleware/auth.js';
import type { LimitConfig } from '../middleware/security.js';
import { startGeneration } from '../services/ai/generationJob.js';
import * as proposals from '../services/ai/proposalService.js';
import { usageSummary } from '../services/ai/usage.js';
import { AppError } from '../utils/appError.js';
import { oid } from '../utils/ids.js';
import { IdParams, validated } from '../utils/request.js';
import type { RouteDeps } from './auth.js';

const MilestoneRefParams = z
  .object({ id: ObjectIdStringSchema, ref: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/) })
  .strict();

export interface AiRouteDeps extends RouteDeps {
  ai: proposals.AiServiceDeps & { provider: 'gemini' | 'fake' | 'none'; burst: LimitConfig };
}

/** Per-user burst limit on AI calls (after auth, so the key is the user, not the IP). */
export function aiBurstLimiter(cfg: LimitConfig): RequestHandler {
  return rateLimit({
    windowMs: cfg.windowMs,
    limit: cfg.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => req.actor?.userId.toHexString() ?? 'anonymous',
    handler: (_req, _res, next) =>
      next(new AppError('RATE_LIMITED', 429, 'Too many AI requests. Please wait a minute.')),
  });
}

/** /api/ai: prompt-to-tracker proposals (ARCHITECTURE §5.3). */
export function aiRouter(deps: AiRouteDeps): Router {
  const r = Router();
  r.use(requireAuth(deps.auth, deps.now));
  const burst = aiBurstLimiter(deps.ai.burst);

  r.post(
    '/intake',
    burst,
    validated({ body: IntakeRequestSchema }, async ({ body }, req, res) => {
      res.json({ data: await proposals.intake(deps.ai, actorOf(req), body, deps.now()) });
    }),
  );
  r.get(
    '/proposals',
    validated({}, async (_input, req, res) => {
      res
        .set('Cache-Control', 'no-store')
        .json({ data: await proposals.listOpenProposals(actorOf(req), deps.now()) });
    }),
  );
  r.get(
    '/proposals/:id',
    validated({ params: IdParams }, async ({ params }, req, res) => {
      res
        .set('Cache-Control', 'no-store')
        .json({ data: await proposals.getProposal(actorOf(req), oid(params.id), deps.now()) });
    }),
  );
  /** Phase 6: runs the outline and first tasks in the background; poll GET /proposals/:id. */
  r.post(
    '/proposals/:id/generate',
    burst,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      const data = await startGeneration(deps.ai, actorOf(req), oid(params.id), deps.now, req.log);
      res.status(202).json({ data });
    }),
  );
  r.post(
    '/proposals/:id/outline',
    burst,
    validated(
      { params: IdParams, body: OutlineRequestSchema },
      async ({ params, body }, req, res) => {
        res.json({
          data: await proposals.generateOutline(
            deps.ai,
            actorOf(req),
            oid(params.id),
            body.instruction,
            deps.now(),
          ),
        });
      },
    ),
  );
  r.post(
    '/proposals/:id/tasks',
    burst,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      res.json({
        data: await proposals.generateFirstTasks(deps.ai, actorOf(req), oid(params.id), deps.now()),
      });
    }),
  );
  r.post(
    '/proposals/:id/milestones/:ref/regenerate',
    burst,
    validated(
      { params: MilestoneRefParams, body: RegenerateMilestoneSchema },
      async ({ params, body }, req, res) => {
        res.json({
          data: await proposals.regenerateMilestone(
            deps.ai,
            actorOf(req),
            oid(params.id),
            params.ref,
            body.instruction,
            deps.now(),
          ),
        });
      },
    ),
  );
  r.patch(
    '/proposals/:id',
    validated(
      { params: IdParams, body: ProposalPatchSchema },
      async ({ params, body }, req, res) => {
        res.json({
          data: await proposals.patchDraft(
            actorOf(req),
            oid(params.id),
            body.draft,
            body.revision,
            deps.now(),
          ),
        });
      },
    ),
  );
  r.post(
    '/proposals/:id/reject',
    validated({ params: IdParams }, async ({ params }, req, res) => {
      await proposals.rejectProposal(actorOf(req), oid(params.id));
      res.status(204).end();
    }),
  );
  return r;
}

/** POST /api/trackers/from-proposal: the only path that persists AI output. */
export function fromProposalRouter(deps: AiRouteDeps): Router {
  const r = Router();
  r.post(
    '/from-proposal',
    requireAuth(deps.auth, deps.now),
    validated({ body: SaveFromProposalSchema }, async ({ body }, req, res) => {
      res
        .status(201)
        .json({ data: await proposals.saveFromProposal(actorOf(req), body, deps.now()) });
    }),
  );
  return r;
}

/** GET /api/me/ai-usage */
export function aiUsageRouter(deps: AiRouteDeps): Router {
  const r = Router();
  r.get(
    '/ai-usage',
    requireAuth(deps.auth, deps.now),
    validated({}, async (_input, req, res) => {
      res.set('Cache-Control', 'no-store').json({
        data: await usageSummary(actorOf(req), deps.ai.quotas, deps.ai.provider, deps.now()),
      });
    }),
  );
  return r;
}
