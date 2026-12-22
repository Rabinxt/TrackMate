import { Router } from 'express';
import {
  InvitationCreateSchema,
  InviteTokenParams,
  MemberParams,
  MemberRoleUpdateSchema,
  TransferOwnershipSchema,
  UsernameParams,
} from '@trackmate/shared';
import { actorOf, optionalAuth, requireAuth } from '../middleware/auth.js';
import { invitationLimiter } from '../middleware/security.js';
import * as sharing from '../services/tracker/sharingService.js';
import { oid } from '../utils/ids.js';
import { IdParams, validated } from '../utils/request.js';
import type { RouteDeps } from './auth.js';

/** Phase 9 sharing routes (mounted at /api). */
export function sharingRouter(deps: RouteDeps & { appOrigin: string }): Router {
  const r = Router();
  const auth = requireAuth(deps.auth, deps.now);
  // One limiter for all invitation answers and previews, so they share a budget per IP.
  const inviteLimit = invitationLimiter(deps.limits.invitations);

  r.get(
    '/users/by-username/:username',
    auth,
    validated({ params: UsernameParams }, async ({ params }, _req, res) => {
      res.json({ data: await sharing.profileByUsername(params.username) });
    }),
  );

  // Members and roles
  r.get(
    '/trackers/:id/members',
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      res.json({ data: await sharing.listMembers(actorOf(req), oid(params.id)) });
    }),
  );
  r.patch(
    '/trackers/:id/members/:userId',
    auth,
    validated(
      { params: MemberParams, body: MemberRoleUpdateSchema },
      async ({ params, body }, req, res) => {
        res.json({
          data: await sharing.updateMemberRole(
            actorOf(req),
            oid(params.id),
            oid(params.userId),
            body.role,
            deps.now(),
          ),
        });
      },
    ),
  );
  r.delete(
    '/trackers/:id/members/:userId',
    auth,
    validated({ params: MemberParams }, async ({ params }, req, res) => {
      await sharing.removeMember(actorOf(req), oid(params.id), oid(params.userId), deps.now());
      res.status(204).end();
    }),
  );
  r.post(
    '/trackers/:id/leave',
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      await sharing.leaveTracker(actorOf(req), oid(params.id), deps.now());
      res.status(204).end();
    }),
  );
  r.post(
    '/trackers/:id/transfer',
    auth,
    validated(
      { params: IdParams, body: TransferOwnershipSchema },
      async ({ params, body }, req, res) => {
        res.json({
          data: await sharing.transferOwnership(
            actorOf(req),
            oid(params.id),
            oid(body.userId),
            deps.now(),
          ),
        });
      },
    ),
  );

  // Invitations
  r.post(
    '/trackers/:id/invitations',
    auth,
    validated(
      { params: IdParams, body: InvitationCreateSchema },
      async ({ params, body }, req, res) => {
        res.status(201).json({
          data: await sharing.createInvitation(
            actorOf(req),
            oid(params.id),
            body,
            deps.now(),
            deps.appOrigin,
          ),
        });
      },
    ),
  );
  r.get(
    '/trackers/:id/invitations',
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      res
        .set('Cache-Control', 'no-store')
        .json({ data: await sharing.listInvitations(actorOf(req), oid(params.id), deps.now()) });
    }),
  );
  r.delete(
    '/invitations/:id',
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      await sharing.revokeInvitation(actorOf(req), oid(params.id));
      res.status(204).end();
    }),
  );
  r.get(
    '/me/invitations',
    auth,
    validated({}, async (_input, req, res) => {
      res
        .set('Cache-Control', 'no-store')
        .json({ data: await sharing.myInvitations(actorOf(req), deps.now()) });
    }),
  );
  r.post(
    '/invitations/:id/accept',
    inviteLimit,
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      res.json({
        data: await sharing.respondToInvitation(actorOf(req), oid(params.id), true, deps.now()),
      });
    }),
  );
  r.post(
    '/invitations/:id/decline',
    inviteLimit,
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      res.json({
        data: await sharing.respondToInvitation(actorOf(req), oid(params.id), false, deps.now()),
      });
    }),
  );
  // Link invitations: a preview anyone with the link can see; accepting needs an account.
  r.get(
    '/invitations/by-token/:token',
    inviteLimit,
    optionalAuth(deps.auth, deps.now),
    validated({ params: InviteTokenParams }, async ({ params }, req, res) => {
      res
        .set('Cache-Control', 'no-store')
        .json({ data: await sharing.previewInvitation(req.actor, params.token, deps.now()) });
    }),
  );
  r.post(
    '/invitations/by-token/:token/accept',
    inviteLimit,
    auth,
    validated({ params: InviteTokenParams }, async ({ params }, req, res) => {
      res.json({ data: await sharing.acceptByToken(actorOf(req), params.token, deps.now()) });
    }),
  );

  // Per-member habit progress
  r.get(
    '/habits/:id/members-progress',
    auth,
    validated({ params: IdParams }, async ({ params }, req, res) => {
      res.json({
        data: await sharing.habitMembersProgress(actorOf(req), oid(params.id), deps.now()),
      });
    }),
  );
  return r;
}
