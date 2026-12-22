import type { EntryValue, Metric } from '@trackmate/shared';

export type RawValues = Record<string, string | boolean>;

/** Form values → API values (display units). Empty fields are left out. */
export function toEntryValues(
  metrics: Pick<Metric, 'key' | 'kind'>[],
  raw: RawValues,
): EntryValue[] {
  const out: EntryValue[] = [];
  for (const m of metrics) {
    const v = raw[m.key];
    if (v === undefined || v === '') continue;
    if (m.kind === 'boolean') out.push({ metric: m.key, value: v === true });
    else if (m.kind === 'text') {
      if (typeof v === 'string' && v.trim()) out.push({ metric: m.key, value: v.trim() });
    } else {
      const n = Number(v);
      if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(n))
        out.push({ metric: m.key, value: n });
    }
  }
  return out;
}

/** "250.5 AUD", "45 min", "3 bugs" */
export function formatMetric(
  m: Pick<Metric, 'kind' | 'unit' | 'currency'>,
  value: number | string | boolean | null,
): string {
  if (value === null) return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string') return value;
  if (m.kind === 'currency') {
    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: m.currency ?? 'USD',
      }).format(value);
    } catch {
      return `${value.toLocaleString()} ${m.currency ?? ''}`.trim();
    }
  }
  const unit = m.kind === 'duration_minutes' ? 'min' : (m.unit ?? '');
  return `${Number.isInteger(value) ? value : value.toFixed(1)}${unit ? ` ${unit}` : ''}`;
}
