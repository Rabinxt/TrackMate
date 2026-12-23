/**
 * Public landing page (Phase 6; Line redesign, Phase 11). No invented numbers or testimonials: it
 * explains the product. The hero's 3D network is decorative and lazy-loaded (TransitHero).
 */
import { ShieldCheck } from 'lucide-react';
import { Link } from 'react-router';
import { TransitHero } from '@/components/landing/TransitHero';
import { Button } from '@/components/ui/button';
import { brand } from '@/config/brand';
import { useMe } from '@/hooks/useAuth';
import { EXAMPLE_PROMPTS } from './NewTrackerPage';

const FEATURES = [
  {
    title: 'Plans from a sentence',
    text: 'Describe a goal and get phases, milestones, first tasks and habits. You review and edit everything before it is saved.',
  },
  {
    title: 'Tasks and milestones',
    text: 'Tick tasks off and watch your line fill. Progress is calculated by the app, never guessed.',
  },
  {
    title: 'Habits and streaks',
    text: 'Check in daily or a few times a week. Rest days and skips never break a streak, and "today" follows your timezone.',
  },
  {
    title: 'Metrics and targets',
    text: 'Log minutes, money, counts or ratings, and track a total target like saving A$5,000.',
  },
  {
    title: 'Calendar and notes',
    text: 'See every due task and check-in in one month view, and keep what you learn next to the plan.',
  },
  {
    title: 'Shared lines',
    text: 'Invite a friend to view or edit a tracker. Each person keeps their own streaks.',
  },
];

const STEPS = [
  {
    title: 'Describe your goal',
    text: 'Your goal, the time you have and your deadline, in plain words.',
  },
  {
    title: 'Review the plan',
    text: 'Edit milestones, tasks and dates. Ask the AI to improve it, or save it as is.',
  },
  {
    title: 'Track every day',
    text: 'Complete tasks, check in habits and plan the next weeks as you go.',
  },
];

export function LandingPage() {
  const me = useMe();
  const cta = me.data ? (
    <Button asChild size="lg" variant="signal">
      <Link to="/app">Open your trackers</Link>
    </Button>
  ) : (
    <Button asChild size="lg" variant="signal">
      <Link to="/register">Start for free</Link>
    </Button>
  );
  return (
    <div>
      <section className="border-b-2">
        <div className="mx-auto grid max-w-6xl items-center gap-8 px-4 py-12 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] md:py-20">
          <div className="space-y-6">
            <h1 className="text-4xl font-extrabold sm:text-5xl">
              Every goal is a line. Every milestone, a station.
            </h1>
            <p className="text-lg text-muted-foreground">
              {brand.name} turns one sentence into a plan: milestones, daily tasks, habits and the
              numbers that matter. Then it shows each goal as a line you ride, how far you've come
              and whether you're on pace.
            </p>
            <div className="flex flex-wrap gap-4">
              {cta}
              {!me.data && (
                <Button asChild size="lg" variant="outline">
                  <Link to="/login">Log in</Link>
                </Button>
              )}
            </div>
          </div>
          {/* Decorative: an illustration of several goals drawn as an interconnected network. */}
          <TransitHero className="h-72 w-full sm:h-96" />
        </div>
      </section>

      <section className="mx-auto max-w-6xl space-y-8 px-4 py-16" aria-labelledby="how-heading">
        <h2 id="how-heading" className="text-3xl font-extrabold">
          How it works
        </h2>
        {/* A real sequence, so it's drawn as three stops on a line. */}
        <ol className="relative grid gap-8 md:grid-cols-3">
          <span
            aria-hidden
            className="absolute left-[11px] top-3 bottom-3 w-1.5 rounded-full bg-primary md:bottom-auto md:left-3 md:right-3 md:top-[9px] md:h-1.5 md:w-auto"
          />
          {STEPS.map((s, i) => (
            <li key={s.title} className="relative pl-12 md:pl-0 md:pt-12">
              <span
                aria-hidden
                className="absolute left-0 top-0 grid size-7 place-items-center rounded-full border-4 border-primary bg-background font-display text-xs font-extrabold"
              >
                {i + 1}
              </span>
              <h3 className="text-xl font-bold">{s.title}</h3>
              <p className="mt-1 text-muted-foreground">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="border-y-2 bg-card" aria-labelledby="features-heading">
        <div className="mx-auto max-w-6xl space-y-8 px-4 py-16">
          <h2 id="features-heading" className="text-3xl font-extrabold">
            One tracker for learning, projects, habits and savings
          </h2>
          <ul className="grid gap-x-12 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ title, text }) => (
              <li key={title} className="border-l-4 border-foreground pl-4">
                <h3 className="text-lg font-bold">{title}</h3>
                <p className="mt-1 text-muted-foreground">{text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section
        className="mx-auto max-w-6xl space-y-6 px-4 py-16"
        aria-labelledby="examples-heading"
      >
        <h2 id="examples-heading" className="text-3xl font-extrabold">
          Try a goal like…
        </h2>
        <ul className="divide-y rounded-lg border-2 border-foreground bg-card">
          {EXAMPLE_PROMPTS.map((p) => (
            <li key={p}>
              <Link
                to={me.data ? '/app/new' : '/register'}
                state={me.data ? { prompt: p } : undefined}
                className="block px-4 py-4 hover:bg-muted"
              >
                “{p}”
              </Link>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-4 rounded-lg bg-board p-6 text-board-foreground">
          <ShieldCheck className="size-6 shrink-0 text-board-accent" aria-hidden />
          <p className="min-w-0 flex-1">
            The AI only proposes. Nothing is created, changed or deleted until you approve it, and
            your notes and completed work are never touched.
          </p>
          {cta}
        </div>
      </section>
    </div>
  );
}
