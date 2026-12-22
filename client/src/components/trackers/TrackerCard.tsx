import { CATEGORY_PRESETS, type Tracker } from '@trackmate/shared';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';
import { ProgressBar } from './ProgressBar';

function summary(t: Tracker): string {
  if (t.progress.isEmpty) {
    return t.progressConfig.model === 'habit' || t.progressConfig.model === 'metric_target'
      ? 'No check-ins yet'
      : 'No tasks yet';
  }
  const unit =
    t.progressConfig.model === 'habit'
      ? 'days'
      : t.progressConfig.model === 'metric_target'
        ? ''
        : 'tasks';
  return `${t.progress.percent}%${unit ? ` · ${t.progress.completed}/${t.progress.eligible} ${unit}` : ''}`;
}

/** A tracker as a grid card or a list row. */
export function TrackerCard({
  tracker: t,
  layout = 'grid',
}: {
  tracker: Tracker;
  layout?: 'grid' | 'list';
}) {
  const behind =
    t.progress.expectedPercent != null &&
    !t.progress.isEmpty &&
    t.progress.percent + 10 < t.progress.expectedPercent;
  if (layout === 'list') {
    return (
      <Link
        to={`/app/trackers/${t.id}`}
        className="grid items-center gap-x-4 gap-y-1 px-4 py-3 text-sm hover:bg-muted/50 sm:grid-cols-[1fr_8rem_10rem_7rem]"
      >
        <span className="min-w-0 truncate font-medium">{t.title}</span>
        <span className="text-muted-foreground">{CATEGORY_PRESETS[t.category].label}</span>
        <span className="flex items-center gap-2">
          <ProgressBar
            percent={t.progress.percent}
            label={`${t.title} progress`}
            className="h-1.5"
          />
          <span className="w-10 shrink-0 text-right text-xs text-muted-foreground">
            {t.progress.percent}%
          </span>
        </span>
        <span className="text-xs text-muted-foreground sm:text-right">
          {t.targetDate ? `Due ${t.targetDate}` : 'No deadline'}
        </span>
      </Link>
    );
  }
  return (
    <Link
      to={`/app/trackers/${t.id}`}
      className={cn(
        'flex h-full flex-col gap-3 rounded-lg border bg-card p-4 transition-colors hover:border-primary/50 hover:shadow-sm',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="font-medium">{t.title}</span>
        <Badge className="shrink-0">{CATEGORY_PRESETS[t.category].label}</Badge>
      </div>
      {t.goal && <p className="line-clamp-2 text-sm text-muted-foreground">{t.goal}</p>}
      <div className="mt-auto space-y-2">
        <ProgressBar
          percent={t.progress.percent}
          expected={t.progress.expectedPercent}
          label={`${t.title} progress`}
        />
        <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
          <span>{summary(t)}</span>
          {t.targetDate && <span>· due {t.targetDate}</span>}
          {t.status !== 'active' && <span>· {t.status}</span>}
          {t.role !== 'owner' && <span>· {t.role}</span>}
          {behind && <span className="text-warning-strong">· behind schedule</span>}
        </p>
      </div>
    </Link>
  );
}
