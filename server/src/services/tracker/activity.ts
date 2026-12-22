import type { ClientSession, Types } from 'mongoose';
import { ActivityLog } from '../../models/index.js';

export interface ActivityEvent {
  userId: Types.ObjectId;
  trackerId: Types.ObjectId | null;
  action: string;
  entity?: { type: string; id: Types.ObjectId };
  description: string;
  metadata?: Record<string, unknown>;
  audit?: boolean;
}

/** Append-only history (DATABASE §2.12). Completion history lives here (`task.completed`, `task.reopened`). */
export async function logActivity(event: ActivityEvent, session?: ClientSession): Promise<void> {
  await ActivityLog.create([{ ...event, description: event.description.slice(0, 300) }], {
    session,
  });
}
