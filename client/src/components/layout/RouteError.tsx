/**
 * Shown instead of a page that failed to render or load (Phase 10). Never shows stack traces.
 * A chunk that fails to load usually means a new release replaced the files: reloading fixes it.
 */
import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { Button } from '@/components/ui/button';

const CHUNK_ERROR =
  /dynamically imported module|Importing a module script failed|error loading dynamically|Failed to fetch/i;

/** True for a lazy page whose file could not be fetched (looks through wrapped causes). */
export function isChunkLoadError(error: unknown, depth = 0): boolean {
  if (!(error instanceof Error) || depth > 3) return false;
  return (
    error.name === 'ChunkLoadError' ||
    CHUNK_ERROR.test(error.message) ||
    isChunkLoadError(error.cause, depth + 1)
  );
}

export function RouteError({ bare = false }: { bare?: boolean }) {
  const error = useRouteError();
  const chunk = isChunkLoadError(error);
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  const title = chunk
    ? 'A new version of TrackMate is available'
    : notFound
      ? 'Page not found'
      : 'Something went wrong on this page';
  const body = chunk
    ? 'Reload to get the latest version. Nothing you saved is lost.'
    : notFound
      ? 'The link may be wrong or out of date.'
      : 'Your data is safe. Try again, and if it keeps happening, reload the app.';
  return (
    <div
      role="alert"
      className={
        bare ? 'mx-auto max-w-lg space-y-4 px-4 py-16' : 'mx-auto max-w-lg space-y-4 py-12'
      }
    >
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      <p className="text-muted-foreground">{body}</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => window.location.reload()}>{chunk ? 'Reload' : 'Try again'}</Button>
        <Button asChild variant="outline">
          <Link to="/app" reloadDocument={bare}>
            Go to overview
          </Link>
        </Button>
      </div>
    </div>
  );
}
