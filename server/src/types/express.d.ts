import type { Types } from 'mongoose';

export interface Actor {
  userId: Types.ObjectId;
  timezone: string;
  sessionId: Types.ObjectId;
}

declare module 'express-serve-static-core' {
  interface Request {
    /** Set by requireAuth. */
    actor?: Actor;
  }
}
