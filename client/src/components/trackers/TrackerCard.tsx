import { CATEGORY_PRESETS, type Tracker } from '@trackmate/shared';
import { Link } from 'react-router';
import { LineBullet } from '@/components/line/LineDiagram';
import { Badge } from '@/components/ui/primitives';
import { lineColor } from '@/lib/lines';
import { cn } from '@/lib/utils';
import { formatDay } from '@/utils/time';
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
  return `${t.progress.percent}%${unit ? `, ${t.progress.completed} of ${t.progress.eligible} ${unit}` : ''}`;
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
        className="grid items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted sm:grid-cols-[1fr_8rem_10rem_7rem]"
      >
        <span className="flex min-w-0 items-center gap-3">
          <LineBullet trackerId={t.id} title={t.title} size="sm" />
          <span className="truncate font-bold">{t.title}</span>
        </span>
        <span className="text-muted-foreground">{CATEGORY_PRESETS[t.category].label}</span>
        <span className="flex items-center gap-2">
          <ProgressBar
            percent={t.progress.percent}
            label={`${t.title} progress`}
            color={lineColor(t.id)}
          />
          <span className="w-10 shrink-0 text-right text-xs text-muted-foreground">
            {t.progress.percent}%
          </span>
        </span>
        <span className="text-xs text-muted-foreground sm:text-right">
          {t.targetDate ? `Due ${formatDay(t.targetDate)}` : 'No deadline'}
        </span>
      </Link>
    );
  }
  return (
    <Link
      to={`/app/trackers/${t.id}`}
      className={cn(
        'flex h-full flex-col gap-4 rounded-lg border-2 border-transparent bg-card p-4 transition-colors hover:border-foreground',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="flex min-w-0 items-center gap-3">
          <LineBullet trackerId={t.id} title={t.title} />
          <span className="font-display text-lg font-bold leading-tight">{t.title}</span>
        </span>
        <Badge className="shrink-0">{CATEGORY_PRESETS[t.category].label}</Badge>
      </div>
      {t.goal && <p className="line-clamp-2 text-sm text-muted-foreground">{t.goal}</p>}
      <div className="mt-auto space-y-2">
        <ProgressBar
          percent={t.progress.percent}
          expected={t.progress.expectedPercent}
          label={`${t.title} progress`}
          color={lineColor(t.id)}
        />
        <p className="text-sm text-muted-foreground">
          {[
            summary(t),
            t.targetDate ? `due ${formatDay(t.targetDate)}` : null,
            t.status !== 'active' ? t.status : null,
            t.role !== 'owner' ? t.role : null,
          ]
            .filter(Boolean)
            .join(', ')}
          {behind && <span className="font-bold text-warning-strong">, behind pace</span>}
        </p>
      </div>
    </Link>
  );
}
