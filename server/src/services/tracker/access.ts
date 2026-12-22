/**
 * Authorization (ARCHITECTURE §6, DATABASE §4). Every tracker-scoped operation goes through here.
 * Non-members get 404 (no existence leak); members below the required role get 403.
 */
import type { Types } from 'mongoose';
import { roleAtLeast, type Role } from '@trackmate/shared';
import { Tracker, TrackerMember, type TrackerDoc } from '../../models/index.js';
import type { Actor } from '../../types/express.js';
import { AppError } from '../../utils/appError.js';

export interface TrackerAccess {
  tracker: TrackerDoc;
  role: Role;
}

export const trackerNotFound = () => new AppError('NOT_FOUND', 404, 'Tracker not found.');

export async function requireTrackerRole(
  actor: Actor,
  trackerId: Types.ObjectId,
  min: Role,
): Promise<TrackerAccess> {
  // Both in one round trip; a non-member still learns nothing (same 404, tracker not returned).
  const [membership, tracker] = await Promise.all([
    TrackerMember.findOne({ trackerId, userId: actor.userId }).lean(),
    Tracker.findById(trackerId).lean<TrackerDoc>(),
  ]);
  if (!membership || !tracker) throw trackerNotFound();
  if (!roleAtLeast(membership.role, min)) {
    throw new AppError('FORBIDDEN', 403, `This action needs ${min} access to the tracker.`);
  }
  return { tracker, role: membership.role };
}
