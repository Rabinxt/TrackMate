import { Router } from 'express';
import { z } from 'zod';
import {
  MilestoneCreateSchema,
  MilestoneUpdateSchema,
  ObjectIdStringSchema,
  SectionCreateSchema,
  SectionUpdateSchema,
  TaskCompleteSchema,
  TaskCreateSchema,
  TaskListQuerySchema,
  TaskUpdateSchema,
  TrackerCreateSchema,
  TrackerListQuerySchema,
  TrackerUpdateSchema,
} from '@trackmate/shared';
import { actorOf, requireAuth } from '../middleware/auth.js';
import { computeProgress, summary } from '../services/progress/progressService.js';
import { requireTrackerRole } from '../services/tracker/access.js';
import * as plan from '../services/tracker/planService.js';
import * as tasks from '../services/tracker/taskService.js';
import * as trackers from '../services/tracker/trackerService.js';
import { oid } from '../utils/ids.js';
import { IdParams, validated } from '../utils/request.js';
import type { RouteDeps } from './auth.js';

const MilestoneDeleteQuery = z
  .object({ moveTasksTo: z.union([z.literal('none'), ObjectIdStringSchema]).default('none') })
  .strict();

/** /api/trackers and everything nested under a tracker. */
export function trackersRouter(deps: RouteDeps): Router {
  const r = Router();
  r.use(requireAuth(deps.auth, deps.now));

  r.get(
    '/',
    validated({ query: TrackerListQuerySchema }, async ({ query }, req, res) => {
      res.json(await trackers.listTrackers(actorOf(req), query));
    }),
  );
  r.post(
    '/',
    validated({ body: TrackerCreateSchema }, async ({ body }, req, res) => {
      res.status(201).json({ data: await trackers.createTracker(actorOf(req), body, deps.now()) });
    }),
  );
  r.get(
    '/:id',
    validated({ params: IdParams }, async ({ params }, req, res) => {
      res.json({ data: await trackers.getTrackerDetail(actorOf(req), oid(params.id), deps.now()) });
    }),
  );
  r.patch(
    '/:id',
    validated(
      { params: IdParams, body: TrackerUpdateSchema },
      async ({ params, body }, req, res) => {
        res.json({
          data: await trackers.updateTracker(actorOf(req), oid(params.id), body, deps.now()),
        });
      },
    ),
  );
  r.delete(
    '/:id',
    validated({ params: IdParams }, async ({ params }, req, res) => {
      await trackers.deleteTracker(actorOf(req), oid(params.id));
      res.status(204).end();
    }),
  );

  r.get(
    '/:id/progress',
    validated({ params: IdParams }, async ({ params }, req, res) => {
      const { tracker } = await requireTrackerRole(actorOf(req), oid(params.id), 'viewer');
      const { progress } = await computeProgress(tracker, deps.now());
      res.json({
        data: { ...summary(progress), model: progress.model, milestones: progress.milestones },
      });
    }),
  );

  r.get(
    '/:id/sections',
    validated({ params: IdParams }, async ({ params }, req, res) => {
      res.json({ data: await plan.listSections(actorOf(req), oid(params.id)) });
    }),
  );
  r.post(
    '/:id/sections',
    validated(
      { params: IdParams, body: SectionCreateSchema },
      async ({ params, body }, req, res) => {
        res
          .status(201)
          .json({ data: await plan.createSection(actorOf(req), oid(params.id), body) });
      },
    ),
  );

  r.get(
    '/:id/milestones',
    validated({ params: IdParams }, async ({ params }, req, res) => {
      res.json({ data: await plan.listMilestones(actorOf(req), oid(params.id), deps.now()) });
    }),
  );
  r.post(
    '/:id/milestones',
    validated(
      { params: IdParams, body: MilestoneCreateSchema },
      async ({ params, body }, req, res) => {
        res.status(201).json({
          data: await plan.createMilestone(actorOf(req), oid(params.id), body, deps.now()),
        });
      },
    ),
  );

  r.get(
    '/:id/tasks',
    validated(
      { params: IdParams, query: TaskListQuerySchema },
      async ({ params, query }, req, res) => {
        res.json(await tasks.listTasks(actorOf(req), oid(params.id), query));
      },
    ),
  );
  r.post(
    '/:id/tasks',
    validated({ params: IdParams, body: TaskCreateSchema }, async ({ params, body }, req, res) => {
      res
        .status(201)
        .json({ data: await tasks.createTask(actorOf(req), oid(params.id), body, deps.now()) });
    }),
  );

  return r;
}

/** /api/sections, /api/milestones and /api/tasks by id. */
export function itemsRouter(deps: RouteDeps): Router {
  const r = Router();
  // Auth per route (not r.use): this router is mounted at /api, so unknown paths must fall
  // through to the JSON 404 instead of being answered with 401.
  const auth = requireAuth(deps.auth, deps.now);

  r.patch(
    '/sections/:id',
    auth,
    validated(
      { params: IdParams, body: SectionUpdateSchema },
      async ({ params, body }, req, res) => {
        res.json({ data: await plan.updateSection(actorOf(req), oid(params.id), body) });
      },
    ),
  );
  r.delete(
    '/sections/:id',
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      await plan.deleteSection(actorOf(req), oid(params.id));
      res.status(204).end();
    }),
  );

  r.patch(
    '/milestones/:id',
    auth,
    validated(
      { params: IdParams, body: MilestoneUpdateSchema },
      async ({ params, body }, req, res) => {
        res.json({
          data: await plan.updateMilestone(actorOf(req), oid(params.id), body, deps.now()),
        });
      },
    ),
  );
  r.delete(
    '/milestones/:id',
    auth,
    validated(
      { params: IdParams, query: MilestoneDeleteQuery },
      async ({ params, query }, req, res) => {
        const target = query.moveTasksTo === 'none' ? null : oid(query.moveTasksTo);
        await plan.deleteMilestone(actorOf(req), oid(params.id), target, deps.now());
        res.status(204).end();
      },
    ),
  );
  for (const [path, completed] of [
    ['/milestones/:id/complete', true],
    ['/milestones/:id/reopen', false],
  ] as const) {
    r.post(
      path,
      auth,
      validated({ params: IdParams }, async ({ params }, req, res) => {
        res.json({
          data: await plan.setMilestoneCompleted(
            actorOf(req),
            oid(params.id),
            completed,
            deps.now(),
          ),
        });
      }),
    );
  }

  r.get(
    '/tasks/:id',
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      res.json({ data: await tasks.getTask(actorOf(req), oid(params.id)) });
    }),
  );
  r.patch(
    '/tasks/:id',
    auth,
    validated({ params: IdParams, body: TaskUpdateSchema }, async ({ params, body }, req, res) => {
      res.json({ data: await tasks.updateTask(actorOf(req), oid(params.id), body, deps.now()) });
    }),
  );
  r.delete(
    '/tasks/:id',
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      await tasks.deleteTask(actorOf(req), oid(params.id), deps.now());
      res.status(204).end();
    }),
  );
  r.post(
    '/tasks/:id/complete',
    auth,
    validated(
      { params: IdParams, body: TaskCompleteSchema },
      async ({ params, body }, req, res) => {
        res.json({
          data: await tasks.setTaskStatus(
            actorOf(req),
            oid(params.id),
            'completed',
            deps.now(),
            body,
          ),
        });
      },
    ),
  );
  r.post(
    '/tasks/:id/reopen',
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      res.json({
        data: await tasks.setTaskStatus(actorOf(req), oid(params.id), 'not_started', deps.now()),
      });
    }),
  );

  return r;
}
