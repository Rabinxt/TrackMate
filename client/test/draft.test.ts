import { describe, expect, it } from 'vitest';
import { validateDraft, type NewTrackerDraft } from '@trackmate/shared';
import { canRegenerate, draftReducer, newRef } from '@/utils/draft';

const draft = (): NewTrackerDraft => ({
  title: 'Learn Linux',
  description: '',
  category: 'learning',
  goal: '',
  startDate: '2027-01-04',
  targetDate: '2027-01-31',
  progressModel: 'milestones',
  progressMetricKey: null,
  modules: { plan: true, habits: false, metrics: false },
  sections: [{ ref: 's1', title: 'Basics', description: '' }],
  milestones: [
    {
      ref: 'm1',
      sectionRef: 's1',
      title: 'Shell',
      description: '',
      dueDate: '2027-01-10',
      weight: 1,
      completionCriteria: '',
      plannedTopics: [],
    },
    {
      ref: 'm2',
      sectionRef: 's1',
      title: 'Files',
      description: '',
      dueDate: '2027-01-24',
      weight: 1,
      completionCriteria: '',
      plannedTopics: [],
    },
    {
      ref: 'm3',
      sectionRef: 's1',
      title: 'Scripts',
      description: '',
      dueDate: '2027-01-31',
      weight: 1,
      completionCriteria: '',
      plannedTopics: [],
    },
  ],
  tasks: [
    {
      ref: 't1',
      milestoneRef: 'm1',
      title: 'Install',
      description: '',
      dueDate: '2027-01-04',
      estimatedMinutes: 60,
      priority: 'high',
      completionCriteria: '',
      dependsOn: [],
      resources: [],
    },
    {
      ref: 't2',
      milestoneRef: 'm1',
      title: 'cd',
      description: '',
      dueDate: '2027-01-05',
      estimatedMinutes: 60,
      priority: 'medium',
      completionCriteria: '',
      dependsOn: ['t1'],
      resources: [],
    },
  ],
  habits: [],
  metrics: [],
  generatedThrough: '2027-01-17',
  batchWeeks: 2,
  recommendations: [],
  potentialDifficulties: [],
});

describe('draft editing operations', () => {
  it('changing the start date shifts every date', () => {
    const d = draftReducer(draft(), { type: 'setStartDate', date: '2027-01-11' });
    expect(d.targetDate).toBe('2027-02-07');
    expect(d.tasks.map((t) => t.dueDate)).toEqual(['2027-01-11', '2027-01-12']);
    expect(d.milestones[0]!.dueDate).toBe('2027-01-17');
    expect(d.generatedThrough).toBe('2027-01-24');
  });

  it('removing a task also removes it from other tasks’ dependencies', () => {
    const d = draftReducer(draft(), { type: 'removeTask', ref: 't1' });
    expect(d.tasks.map((t) => t.ref)).toEqual(['t2']);
    expect(d.tasks[0]!.dependsOn).toEqual([]);
    expect(validateDraft(d).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('removing a milestone keeps its tasks (without a milestone)', () => {
    const d = draftReducer(draft(), { type: 'removeMilestone', ref: 'm1' });
    expect(d.milestones.map((m) => m.ref)).toEqual(['m2', 'm3']);
    expect(d.tasks.every((t) => t.milestoneRef === null)).toBe(true);
  });

  it('adds tasks and milestones with unique refs', () => {
    let d = draftReducer(draft(), {
      type: 'addTask',
      milestoneRef: 'm2',
      title: 'ls -la',
      dueDate: null,
    });
    d = draftReducer(d, { type: 'addTask', milestoneRef: 'm2', title: 'chmod', dueDate: null });
    d = draftReducer(d, { type: 'addMilestone', title: 'Extra', dueDate: '2027-01-31' });
    expect(d.tasks.slice(-2).map((t) => t.ref)).toEqual(['ut1', 'ut2']);
    expect(d.milestones.at(-1)).toMatchObject({ ref: 'um1', title: 'Extra', sectionRef: 's1' });
    expect(newRef(d, 'ut')).toBe('ut3');
  });

  it('edits fields, tasks and milestones immutably', () => {
    const before = draft();
    const d = draftReducer(before, {
      type: 'updateTask',
      ref: 't2',
      patch: { title: 'cd and pwd', estimatedMinutes: 45 },
    });
    expect(d.tasks[1]).toMatchObject({ title: 'cd and pwd', estimatedMinutes: 45 });
    expect(before.tasks[1]!.title).toBe('cd');
    expect(draftReducer(d, { type: 'setField', field: 'title', value: 'Linux!' }).title).toBe(
      'Linux!',
    );
  });

  it('only milestones inside the planned window can be regenerated', () => {
    const d = draft();
    expect(canRegenerate(d, 'm1')).toBe(true); // weeks 1
    expect(canRegenerate(d, 'm2')).toBe(true); // weeks 2-3 overlap week 2
    expect(canRegenerate(d, 'm3')).toBe(false); // week 4 is beyond 17 Jan
    expect(canRegenerate({ ...d, generatedThrough: null }, 'm1')).toBe(false);
  });
});
