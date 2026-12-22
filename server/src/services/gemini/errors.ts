import { AppError } from '../../utils/appError.js';
import { AiBusyError, AiCallError, AiInvalidOutputError } from './pipeline.js';

/**
 * Maps AI pipeline failures to the API error envelope (API.md §1) with messages fit for users.
 * Used by the AI endpoints from Phase 4. Ordinary tracker features never depend on these.
 */
export function aiErrorToAppError(err: unknown): AppError {
  if (err instanceof AiBusyError) {
    return new AppError(
      'AI_UNAVAILABLE',
      503,
      'The AI is busy right now. Please try again in a moment.',
    );
  }
  if (err instanceof AiInvalidOutputError) {
    return new AppError(
      'AI_INVALID_OUTPUT',
      502,
      "The AI produced a plan we couldn't use. Please try again, or rephrase your goal.",
    );
  }
  if (err instanceof AiCallError && err.providerError.kind === 'quota') {
    return new AppError(
      'AI_QUOTA_EXCEEDED',
      429,
      "Today's AI limit has been reached. Please try again tomorrow, or create the tracker manually.",
    );
  }
  return new AppError(
    'AI_UNAVAILABLE',
    503,
    'The AI service is unavailable right now. You can still create the tracker manually.',
  );
}
