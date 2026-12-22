import { Router } from 'express';
import { z } from 'zod';
import {
  CalendarDateSchema,
  CheckInUpsertSchema,
  DateRangeQuerySchema,
  EntryCreateSchema,
  EntryListQuerySchema,
  EntryUpdateSchema,
  ObjectIdStringSchema,
} from '@trackmate/shared';
import { actorOf, requireAuth } from '../middleware/auth.js';
import * as habits from '../services/tracker/habitService.js';
import { oid } from '../utils/ids.js';
import { IdParams, validated } from '../utils/request.js';
import type { RouteDeps } from './auth.js';

const CheckInParams = z.object({ id: ObjectIdStringSchema, date: CalendarDateSchema }).strict();

/** /api/habits/:id/..., /api/entries/:id and /api/trackers/:id/entries (mounted at /api). */
export function habitsRouter(deps: RouteDeps): Router {
  const r = Router();
  const auth = requireAuth(deps.auth, deps.now);

  r.get(
    '/habits/:id/stats',
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      res
        .set('Cache-Control', 'no-store')
        .json({ data: await habits.getHabitStats(actorOf(req), oid(params.id), deps.now()) });
    }),
  );
  r.get(
    '/habits/:id/checkins',
    auth,
    validated(
      { params: IdParams, query: DateRangeQuerySchema },
      async ({ params, query }, req, res) => {
        res.json({ data: await habits.listCheckIns(actorOf(req), oid(params.id), query) });
      },
    ),
  );
  r.put(
    '/habits/:id/checkins/:date',
    auth,
    validated(
      { params: CheckInParams, body: CheckInUpsertSchema },
      async ({ params, body }, req, res) => {
        res.json({
          data: await habits.upsertCheckIn(
            actorOf(req),
            oid(params.id),
            params.date,
            body,
            deps.now(),
          ),
        });
      },
    ),
  );
  r.delete(
    '/habits/:id/checkins/:date',
    auth,
    validated({ params: CheckInParams }, async ({ params }, req, res) => {
      await habits.deleteCheckIn(actorOf(req), oid(params.id), params.date, deps.now());
      res.status(204).end();
    }),
  );

  r.get(
    '/trackers/:id/entries',
    auth,
    validated(
      { params: IdParams, query: EntryListQuerySchema },
      async ({ params, query }, req, res) => {
        res.json(await habits.listEntries(actorOf(req), oid(params.id), query));
      },
    ),
  );
  r.post(
    '/trackers/:id/entries',
    auth,
    validated({ params: IdParams, body: EntryCreateSchema }, async ({ params, body }, req, res) => {
      res
        .status(201)
        .json({ data: await habits.createEntry(actorOf(req), oid(params.id), body, deps.now()) });
    }),
  );
  r.patch(
    '/entries/:id',
    auth,
    validated({ params: IdParams, body: EntryUpdateSchema }, async ({ params, body }, req, res) => {
      res.json({ data: await habits.updateEntry(actorOf(req), oid(params.id), body, deps.now()) });
    }),
  );
  r.delete(
    '/entries/:id',
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      await habits.deleteEntry(actorOf(req), oid(params.id), deps.now());
      res.status(204).end();
    }),
  );
  return r;
}
