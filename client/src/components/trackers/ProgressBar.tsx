import { cn } from '@/lib/utils';

/** Real progress from the server; the optional marker shows "expected by today" beside it. */
export function ProgressBar({
  percent,
  expected,
  className,
  label = 'Progress',
}: {
  percent: number;
  expected?: number | null | undefined;
  className?: string;
  label?: string;
}) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className={cn('relative h-2 w-full overflow-hidden rounded-full bg-muted', className)}
    >
      <div
        className="h-full rounded-full bg-primary transition-[width]"
        style={{ width: `${percent}%` }}
      />
      {expected != null && expected > 0 && expected < 100 && (
        <div
          className="absolute top-0 h-full w-0.5 bg-foreground/40"
          style={{ left: `${expected}%` }}
          title={`Expected by today: ${expected}%`}
        />
      )}
    </div>
  );
}
