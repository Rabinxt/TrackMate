import { Router } from 'express';
import { z } from 'zod';
import {
  ActivityQuerySchema,
  AnalyticsQuerySchema,
  ApplyBatchSchema,
  ApplyModificationSchema,
  AssistRequestSchema,
  ModifyRequestSchema,
  CalendarQuerySchema,
  HabitCreateSchema,
  HabitUpdateSchema,
  MetricCreateSchema,
  MetricKeySchema,
  MetricUpdateSchema,
  NoteCreateSchema,
  NoteListQuerySchema,
  NoteUpdateSchema,
  ObjectIdStringSchema,
  TaskBatchRequestSchema,
} from '@trackmate/shared';
import { actorOf, requireAuth } from '../middleware/auth.js';
import * as assist from '../services/ai/assistService.js';
import * as analytics from '../services/analytics/analyticsService.js';
import * as modify from '../services/ai/modifyService.js';
import * as batches from '../services/ai/nextBatchService.js';
import * as admin from '../services/tracker/habitAdminService.js';
import { calendar } from '../services/tracker/calendarService.js';
import * as notes from '../services/tracker/noteService.js';
import { oid } from '../utils/ids.js';
import { IdParams, validated } from '../utils/request.js';
import { aiBurstLimiter, type AiRouteDeps } from './ai.js';

const MetricParams = z.object({ id: ObjectIdStringSchema, key: MetricKeySchema }).strict();
const NotesForTrackerQuery = NoteListQuerySchema.omit({ trackerId: true }).strict();

/** Phase 5b: notes, activity, manual habits/metrics and next-batch generation (mounted at /api). */
export function planningRouter(deps: AiRouteDeps): Router {
  const r = Router();
  const auth = requireAuth(deps.auth, deps.now);
  const burst = aiBurstLimiter(deps.ai.burst);

  // ---------------------------------------------------------------- notes
  r.get(
    '/notes',
    auth,
    validated({ query: NoteListQuerySchema }, async ({ query }, req, res) => {
      res.json(await notes.listNotes(actorOf(req), query));
    }),
  );
  r.get(
    '/trackers/:id/notes',
    auth,
    validated(
      { params: IdParams, query: NotesForTrackerQuery },
      async ({ params, query }, req, res) => {
        res.json(await notes.listNotes(actorOf(req), { ...query, trackerId: params.id }));
      },
    ),
  );
  r.post(
    '/trackers/:id/notes',
    auth,
    validated({ params: IdParams, body: NoteCreateSchema }, async ({ params, body }, req, res) => {
      res.status(201).json({ data: await notes.createNote(actorOf(req), oid(params.id), body) });
    }),
  );
  r.patch(
    '/notes/:id',
    auth,
    validated({ params: IdParams, body: NoteUpdateSchema }, async ({ params, body }, req, res) => {
      res.json({ data: await notes.updateNote(actorOf(req), oid(params.id), body) });
    }),
  );
  r.delete(
    '/notes/:id',
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      await notes.deleteNote(actorOf(req), oid(params.id));
      res.status(204).end();
    }),
  );

  // ---------------------------------------------------------------- activity
  r.get(
    '/trackers/:id/activity',
    auth,
    validated(
      { params: IdParams, query: ActivityQuerySchema },
      async ({ params, query }, req, res) => {
        res.json(await notes.trackerActivity(actorOf(req), oid(params.id), query));
      },
    ),
  );
  r.get(
    '/me/activity',
    auth,
    validated({ query: ActivityQuerySchema }, async ({ query }, req, res) => {
      res.json(await notes.myActivity(actorOf(req), query));
    }),
  );

  // ---------------------------------------------------------------- analytics (Phase 8)
  r.get(
    '/trackers/:id/analytics',
    auth,
    validated(
      { params: IdParams, query: AnalyticsQuerySchema },
      async ({ params, query }, req, res) => {
        res.set('Cache-Control', 'no-store').json({
          data: await analytics.trackerAnalytics(
            actorOf(req),
            oid(params.id),
            query.range,
            deps.now(),
          ),
        });
      },
    ),
  );
  r.get(
    '/me/analytics',
    auth,
    validated({ query: AnalyticsQuerySchema }, async ({ query }, req, res) => {
      res
        .set('Cache-Control', 'no-store')
        .json({ data: await analytics.workspaceAnalytics(actorOf(req), query.range, deps.now()) });
    }),
  );

  // ---------------------------------------------------------------- calendar (Phase 6)
  r.get(
    '/me/calendar',
    auth,
    validated({ query: CalendarQuerySchema }, async ({ query }, req, res) => {
      res
        .set('Cache-Control', 'no-store')
        .json({ data: await calendar(actorOf(req), query, deps.now()) });
    }),
  );

  // ---------------------------------------------------------------- manual habits & metrics
  r.post(
    '/trackers/:id/habits',
    auth,
    validated({ params: IdParams, body: HabitCreateSchema }, async ({ params, body }, req, res) => {
      res
        .status(201)
        .json({ data: await admin.createHabit(actorOf(req), oid(params.id), body, deps.now()) });
    }),
  );
  r.patch(
    '/habits/:id',
    auth,
    validated({ params: IdParams, body: HabitUpdateSchema }, async ({ params, body }, req, res) => {
      res.json({ data: await admin.updateHabit(actorOf(req), oid(params.id), body, deps.now()) });
    }),
  );
  r.post(
    '/habits/:id/archive',
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      await admin.archiveHabit(actorOf(req), oid(params.id), deps.now());
      res.status(204).end();
    }),
  );
  r.post(
    '/trackers/:id/metrics',
    auth,
    validated(
      { params: IdParams, body: MetricCreateSchema },
      async ({ params, body }, req, res) => {
        res
          .status(201)
          .json({ data: await admin.createMetric(actorOf(req), oid(params.id), body, deps.now()) });
      },
    ),
  );
  r.patch(
    '/trackers/:id/metrics/:key',
    auth,
    validated(
      { params: MetricParams, body: MetricUpdateSchema },
      async ({ params, body }, req, res) => {
        res.json({
          data: await admin.updateMetric(
            actorOf(req),
            oid(params.id),
            params.key,
            body,
            deps.now(),
          ),
        });
      },
    ),
  );
  r.post(
    '/trackers/:id/metrics/:key/archive',
    auth,
    validated({ params: MetricParams }, async ({ params }, req, res) => {
      await admin.archiveMetric(actorOf(req), oid(params.id), params.key, deps.now());
      res.status(204).end();
    }),
  );

  // ---------------------------------------------------------------- next task batch
  r.post(
    '/trackers/:id/ai/task-batch',
    auth,
    burst,
    validated(
      { params: IdParams, body: TaskBatchRequestSchema },
      async ({ params, body }, req, res) => {
        res.json({
          data: await batches.generateNextBatch(
            deps.ai,
            actorOf(req),
            oid(params.id),
            body,
            deps.now(),
          ),
        });
      },
    ),
  );
  r.get(
    '/trackers/:id/ai/task-batch',
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      res
        .set('Cache-Control', 'no-store')
        .json({ data: await batches.openBatch(actorOf(req), oid(params.id)) });
    }),
  );
  r.get(
    '/ai/batches/:id',
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      res.json({ data: await batches.getBatch(actorOf(req), oid(params.id)) });
    }),
  );
  r.post(
    '/ai/batches/:id/apply',
    auth,
    validated({ params: IdParams, body: ApplyBatchSchema }, async ({ params, body }, req, res) => {
      res.json({ data: await batches.applyBatch(actorOf(req), oid(params.id), body, deps.now()) });
    }),
  );
  r.post(
    '/ai/batches/:id/reject',
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      await batches.rejectBatch(actorOf(req), oid(params.id));
      res.status(204).end();
    }),
  );
  // ---------------------------------------------------------------- assists and modifications (Phase 7)
  r.post(
    '/trackers/:id/ai/assist',
    auth,
    burst,
    validated(
      { params: IdParams, body: AssistRequestSchema },
      async ({ params, body }, req, res) => {
        res.json({
          data: await assist.runAssist(deps.ai, actorOf(req), oid(params.id), body, deps.now()),
        });
      },
    ),
  );
  r.post(
    '/trackers/:id/ai/modify',
    auth,
    burst,
    validated(
      { params: IdParams, body: ModifyRequestSchema },
      async ({ params, body }, req, res) => {
        res.json({
          data: await modify.generateModification(
            deps.ai,
            actorOf(req),
            oid(params.id),
            body,
            deps.now(),
          ),
        });
      },
    ),
  );
  r.get(
    '/ai/modifications/:id',
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      res
        .set('Cache-Control', 'no-store')
        .json({ data: await modify.getModification(actorOf(req), oid(params.id)) });
    }),
  );
  r.post(
    '/ai/modifications/:id/apply',
    auth,
    validated(
      { params: IdParams, body: ApplyModificationSchema },
      async ({ params, body }, req, res) => {
        res.json({
          data: await modify.applyModification(actorOf(req), oid(params.id), body, deps.now()),
        });
      },
    ),
  );
  r.post(
    '/ai/modifications/:id/reject',
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      await modify.rejectModification(actorOf(req), oid(params.id));
      res.status(204).end();
    }),
  );
  return r;
}
