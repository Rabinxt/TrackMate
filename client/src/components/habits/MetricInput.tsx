import type { Metric } from '@trackmate/shared';
import { Input } from '@/components/ui/field';

/** One input for a metric, by kind (number, yes/no or text). */
export function MetricInput({
  metric,
  value,
  onChange,
  idPrefix,
  disabled,
}: {
  metric: Pick<Metric, 'key' | 'label' | 'kind' | 'unit' | 'currency'>;
  value: string | boolean | undefined;
  onChange: (v: string | boolean) => void;
  idPrefix: string;
  disabled?: boolean;
}) {
  const id = `${idPrefix}-${metric.key}`;
  const unit =
    metric.kind === 'currency'
      ? metric.currency
      : metric.kind === 'duration_minutes'
        ? 'min'
        : metric.unit;
  const label = `${metric.label}${unit ? ` (${unit})` : ''}`;
  if (metric.kind === 'boolean') {
    return (
      <label htmlFor={id} className="flex items-center gap-2 text-sm">
        <input
          id={id}
          type="checkbox"
          checked={value === true}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        {label}
      </label>
    );
  }
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-xs font-medium">
        {label}
      </label>
      <Input
        id={id}
        type={metric.kind === 'text' ? 'text' : 'number'}
        step={metric.kind === 'currency' ? '0.01' : 'any'}
        min={metric.kind === 'rating_1_5' ? 1 : undefined}
        max={metric.kind === 'rating_1_5' ? 5 : undefined}
        value={typeof value === 'string' ? value : ''}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
