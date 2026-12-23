/** Small presentational building blocks of the design system (Phase 6; Line style, Phase 11). */
import { motion } from 'motion/react';
import type { ComponentProps, ReactNode } from 'react';
import { NavLink } from 'react-router';
import { useMotionPresets } from '@/lib/motion';
import { cn } from '@/lib/utils';

export function Card({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div className={cn('rounded-lg border bg-card text-card-foreground', className)} {...props} />
  );
}

export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      aria-hidden
      className={cn('rounded-md bg-muted motion-safe:animate-pulse', className)}
      {...props}
    />
  );
}

/** A labelled loading placeholder: a few skeleton rows. */
export function LoadingRows({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-label={label} className="space-y-2">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-12" />
      ))}
    </div>
  );
}

/** Badges read like signage plates: a 1.5px outline in the state colour, never colour alone. */
const BADGE = {
  default: 'border-line text-foreground',
  primary: 'border-primary text-primary',
  success: 'border-success text-success-strong',
  warning: 'border-warning text-warning-strong',
  destructive: 'border-destructive text-destructive-strong',
} as const;

export function Badge({
  variant = 'default',
  className,
  ...props
}: ComponentProps<'span'> & { variant?: keyof typeof BADGE }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-sm border-[1.5px] px-2 py-0.5 text-xs font-bold',
        BADGE[variant],
        className,
      )}
      {...props}
    />
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-lg border bg-card p-6">
      {/* An unridden track ending at an open station: nothing here yet. */}
      <div className="flex items-center gap-2 text-muted-foreground">
        <svg width="88" height="16" viewBox="0 0 88 16" aria-hidden className="text-line">
          <line
            x1="2"
            y1="8"
            x2="74"
            y2="8"
            stroke="currentColor"
            strokeWidth="4"
            strokeDasharray="6 6"
            strokeLinecap="round"
          />
          <circle cx="80" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="3" />
        </svg>
        {icon && <span className="[&_svg]:size-5">{icon}</span>}
      </div>
      <p className="font-display text-lg font-bold">{title}</p>
      {children && <div className="max-w-prose text-muted-foreground">{children}</div>}
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-3xl font-extrabold">{title}</h1>
        {description && <div className="mt-1 text-lg text-muted-foreground">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/**
 * Route-backed tabs: each tab is a link, so tabs are bookmarkable and work with Back. The active
 * indicator slides to the new tab (shared layout animation).
 */
export function TabNav({
  label,
  tabs,
}: {
  label: string;
  tabs: { to: string; label: string; end?: boolean }[];
}) {
  const { snappy } = useMotionPresets();
  return (
    <nav aria-label={label} className="-mx-4 overflow-x-auto px-4">
      <ul className="flex min-w-max gap-6 border-b-2">
        {tabs.map((t) => (
          <li key={t.to}>
            <NavLink
              to={t.to}
              end={t.end ?? false}
              replace
              className={({ isActive }) =>
                cn(
                  'relative -mb-0.5 inline-block py-2 font-display text-sm font-bold transition-colors',
                  isActive ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                )
              }
            >
              {({ isActive }) => (
                <>
                  {t.label}
                  {isActive && (
                    <motion.span
                      layoutId={`tab-${label}`}
                      transition={snappy}
                      aria-hidden
                      className="absolute inset-x-0 -bottom-0 h-1 rounded-full bg-primary"
                    />
                  )}
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Two or more mutually exclusive options (e.g. grid / list). */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; icon?: ReactNode }[];
  onChange: (v: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex rounded-md border-2 border-foreground bg-card p-0.5"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          aria-label={o.icon ? o.label : undefined}
          title={o.label}
          onClick={() => onChange(o.value)}
          className={cn(
            'inline-flex h-8 items-center gap-1 rounded-sm px-3 font-display text-sm font-bold [&_svg]:size-4',
            value === o.value
              ? 'bg-foreground text-background'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.icon ?? o.label}
        </button>
      ))}
    </div>
  );
}
