/** Public landing page (Phase 6). No invented numbers or testimonials: it explains the product. */
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Flame,
  ListChecks,
  NotebookPen,
  ShieldCheck,
  Sparkles,
  Target,
} from 'lucide-react';
import { Link } from 'react-router';
import { ProgressBar } from '@/components/trackers/ProgressBar';
import { Button } from '@/components/ui/button';
import { Badge, Card } from '@/components/ui/primitives';
import { brand } from '@/config/brand';
import { useMe } from '@/hooks/useAuth';
import { EXAMPLE_PROMPTS } from './NewTrackerPage';

const FEATURES = [
  {
    icon: Sparkles,
    title: 'Plans from a sentence',
    text: 'Describe a goal and get phases, milestones, first tasks and habits. You review and edit everything before it is saved.',
  },
  {
    icon: ListChecks,
    title: 'Tasks and milestones',
    text: 'Tick tasks off and watch milestones fill up. Progress is calculated by the app, never guessed.',
  },
  {
    icon: Flame,
    title: 'Habits and streaks',
    text: 'Check in daily or a few times a week. Rest days and skips never break a streak, and "today" follows your timezone.',
  },
  {
    icon: Target,
    title: 'Metrics and targets',
    text: 'Log minutes, money, counts or ratings, and track a total target like saving A$5,000.',
  },
  {
    icon: CalendarDays,
    title: 'Calendar',
    text: 'See due tasks and habit check-ins across every tracker in one month view.',
  },
  {
    icon: NotebookPen,
    title: 'Notes',
    text: 'Keep what you learn next to the plan, on a tracker or a single task.',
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

function PreviewCard() {
  return (
    <Card className="w-full max-w-md space-y-4 p-5 shadow-xl" aria-label="Example tracker">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold">Cybersecurity roadmap</p>
          <p className="text-sm text-muted-foreground">Job-ready in 6 months</p>
        </div>
        <Badge variant="primary">Example</Badge>
      </div>
      <div className="space-y-1">
        <div className="flex justify-between text-sm">
          <span>Week 3: Networking</span>
          <span className="text-muted-foreground">60%</span>
        </div>
        <ProgressBar percent={60} expected={50} label="Example milestone progress" />
      </div>
      <ul className="space-y-2 text-sm">
        {['Study DNS and DHCP', 'Wireshark: first packet capture', 'Subnetting drills'].map(
          (t, i) => (
            <li key={t} className="flex items-center gap-2">
              <CheckCircle2
                className={i === 0 ? 'size-4 text-success' : 'size-4 text-muted-foreground/40'}
                aria-hidden
              />
              <span className={i === 0 ? 'text-muted-foreground line-through' : ''}>{t}</span>
            </li>
          ),
        )}
      </ul>
      <div className="flex items-center gap-2 rounded-md bg-muted/60 px-3 py-2 text-sm">
        <Flame className="size-4 text-warning" aria-hidden /> Daily lab habit · 5 day streak
      </div>
    </Card>
  );
}

export function LandingPage() {
  const me = useMe();
  const cta = me.data ? (
    <Button asChild size="lg">
      <Link to="/app">
        Open your trackers <ArrowRight />
      </Link>
    </Button>
  ) : (
    <Button asChild size="lg">
      <Link to="/register">
        Start for free <ArrowRight />
      </Link>
    </Button>
  );
  return (
    <div>
      <section className="relative overflow-hidden border-b">
        <div
          className="absolute inset-0 -z-10 bg-gradient-to-b from-primary/10 via-background to-background"
          aria-hidden
        />
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-16 md:grid-cols-2 md:py-24">
          <div className="space-y-6">
            <Badge variant="primary">
              <Sparkles className="size-3" /> AI-planned, you-approved
            </Badge>
            <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
              Turn any goal into a plan you'll actually follow.
            </h1>
            <p className="text-lg text-muted-foreground">
              {brand.name} builds a tracker from one sentence: milestones, daily tasks, habits and
              the numbers that matter. Then it keeps you honest about progress.
            </p>
            <div className="flex flex-wrap gap-3">
              {cta}
              {!me.data && (
                <Button asChild size="lg" variant="outline">
                  <Link to="/login">Log in</Link>
                </Button>
              )}
            </div>
          </div>
          <div className="flex justify-center md:justify-end">
            <PreviewCard />
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl space-y-8 px-4 py-16" aria-labelledby="how-heading">
        <h2 id="how-heading" className="text-2xl font-semibold tracking-tight">
          How it works
        </h2>
        <ol className="grid gap-4 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <Card className="h-full space-y-2 p-5">
                <span className="inline-flex size-8 items-center justify-center rounded-full bg-primary/10 font-semibold text-primary">
                  {i + 1}
                </span>
                <h3 className="font-medium">{s.title}</h3>
                <p className="text-sm text-muted-foreground">{s.text}</p>
              </Card>
            </li>
          ))}
        </ol>
      </section>

      <section className="border-y bg-muted/30" aria-labelledby="features-heading">
        <div className="mx-auto max-w-6xl space-y-8 px-4 py-16">
          <h2 id="features-heading" className="text-2xl font-semibold tracking-tight">
            One tracker for learning, projects, habits and savings
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <li key={title}>
                <Card className="h-full space-y-2 p-5">
                  <Icon className="size-5 text-primary" aria-hidden />
                  <h3 className="font-medium">{title}</h3>
                  <p className="text-sm text-muted-foreground">{text}</p>
                </Card>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section
        className="mx-auto max-w-6xl space-y-6 px-4 py-16"
        aria-labelledby="examples-heading"
      >
        <h2 id="examples-heading" className="text-2xl font-semibold tracking-tight">
          Try a goal like…
        </h2>
        <ul className="grid gap-3 md:grid-cols-2">
          {EXAMPLE_PROMPTS.map((p) => (
            <li key={p}>
              <Link
                to={me.data ? '/app/new' : '/register'}
                state={me.data ? { prompt: p } : undefined}
                className="block rounded-lg border bg-card p-4 text-sm transition-colors hover:border-primary/50"
              >
                “{p}”
              </Link>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-5">
          <ShieldCheck className="size-5 text-primary" aria-hidden />
          <p className="min-w-0 flex-1 text-sm text-muted-foreground">
            The AI only proposes. Nothing is created, changed or deleted until you approve it, and
            your notes and completed work are never touched.
          </p>
          {cta}
        </div>
      </section>
    </div>
  );
}
