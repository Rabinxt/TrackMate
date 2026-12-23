import type { Milestone } from '@trackmate/shared';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { stationsOf } from '@/components/line/LineDiagram';
import { StationList } from '@/components/line/StationList';
import { lineIndex, lineLetter, positionOf } from '@/lib/lines';

const milestone = (
  over: Partial<Milestone> & { status: Milestone['progress']['status'] },
): Milestone => ({
  id: over.id ?? 'm1',
  trackerId: 't1',
  sectionId: null,
  title: over.title ?? 'Week 1: Shell basics',
  description: '',
  dueDate: over.dueDate === undefined ? '2026-12-29' : over.dueDate,
  weight: 1,
  order: over.order ?? 0,
  completionCriteria: '',
  manuallyCompletedAt: null,
  progress: {
    percent: over.status === 'completed' ? 100 : 50,
    completed: over.status === 'completed' ? 2 : 1,
    eligible: 2,
    capped: false,
    fullyPlanned: true,
    status: over.status,
  },
});

describe('line identity and geometry', () => {
  it('gives each tracker a stable colour (1–6) and a letter, independent of list position', () => {
    const ids = ['6b2ad0aafbb55dd733c18ac4', '6b2ad0acfbb55dd733c18ad6', 'abc', 'zzz'];
    for (const id of ids) {
      expect(lineIndex(id)).toBe(lineIndex(id));
      expect(lineIndex(id)).toBeGreaterThanOrEqual(1);
      expect(lineIndex(id)).toBeLessThanOrEqual(6);
    }
    expect(lineLetter('Learn Linux')).toBe('L');
    expect(lineLetter('  3D game')).toBe('3');
    expect(lineLetter('¡Ñandú!')).toBe('Ñ');
  });

  it('places dates on the line by time, clamped to the ends', () => {
    expect(positionOf('2026-12-15', '2026-12-15', '2027-02-20')).toBe(0);
    expect(positionOf('2026-12-29', '2026-12-15', '2027-02-20')).toBeCloseTo(20.9, 1);
    expect(positionOf('2027-03-01', '2026-12-15', '2027-02-20')).toBe(100);
    expect(positionOf('2026-12-01', '2026-12-15', '2027-02-20')).toBe(0);
  });
});

describe('stations: reached only when the milestone is complete', () => {
  it('a half-done milestone whose date is behind you is still an open station', () => {
    const [s] = stationsOf([milestone({ status: 'in_progress', dueDate: '2026-12-20' })]);
    expect(s!.done).toBe(false);
    expect(stationsOf([milestone({ status: 'completed' })])[0]!.done).toBe(true);
    expect(stationsOf([milestone({ status: 'not_started', dueDate: null })])).toEqual([]);
  });

  it('the stations list says "reached" only for completed milestones, with today in date order', () => {
    render(
      <StationList
        trackerId="t1"
        today="2026-12-22"
        milestones={[
          milestone({
            id: 'a',
            title: 'Install tools',
            dueDate: '2026-12-18',
            status: 'completed',
          }),
          milestone({
            id: 'b',
            title: 'Week 1: Shell basics',
            dueDate: '2026-12-29',
            status: 'in_progress',
            order: 1,
          }),
        ]}
      />,
    );
    const items = within(screen.getByRole('list', { name: 'Stations on this line' })).getAllByRole(
      'listitem',
    );
    expect(items.map((li) => li.textContent)).toEqual([
      'Install toolsFri, 18 Dec, reached',
      'Today, Tue, 22 Dec',
      'Week 1: Shell basicsTue, 29 Dec, 1 of 2 done',
    ]);
  });
});
