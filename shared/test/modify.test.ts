import { describe, expect, it } from 'vitest';
import { validateModification, type ModifyContext, type ModifyOperation } from '../src/index.js';

const ctx: ModifyContext = {
  tasks: new Map([
    ['T1', { status: 'completed' }],
    ['T2', { status: 'not_started' }],
    ['T3', { status: 'in_progress' }],
    ['T4', { status: 'skipped' }],
  ]),
  milestones: new Map([
    ['M1', { completed: true }],
    ['M2', { completed: false }],
  ]),
  maxOffset: 30,
};
const op = (o: Partial<ModifyOperation> & Pick<ModifyOperation, 'op'>): ModifyOperation => ({
  ref: null,
  milestoneRef: null,
  title: null,
  description: null,
  priority: null,
  estimatedMinutes: null,
  dueOffsetDays: null,
  reason: 'because',
  ...o,
});
const codes = (ops: ModifyOperation[]) =>
  validateModification({ summary: 's', operations: ops }, ctx)
    .filter((i) => i.severity === 'error')
    .map((i) => i.code);

describe('modification safety rules', () => {
  it('accepts valid operations', () => {
    expect(
      codes([
        op({ op: 'update_task', ref: 'T2', dueOffsetDays: 3 }),
        op({ op: 'update_task', ref: 'T3', priority: 'high', milestoneRef: 'M2' }),
        op({ op: 'create_milestone', ref: 'NM1', title: 'Extra practice' }),
        op({ op: 'create_task', title: 'Drill', milestoneRef: 'NM1', dueOffsetDays: 5 }),
        op({ op: 'update_milestone', ref: 'M2', title: 'Renamed' }),
      ]),
    ).toEqual([]);
  });

  it('completed or skipped work is locked', () => {
    expect(codes([op({ op: 'update_task', ref: 'T1', title: 'x' })])).toContain('COMPLETED_LOCKED');
    expect(codes([op({ op: 'update_task', ref: 'T4', dueOffsetDays: 1 })])).toContain(
      'COMPLETED_LOCKED',
    );
    expect(codes([op({ op: 'propose_remove_task', ref: 'T1' })])).toEqual(
      expect.arrayContaining(['COMPLETED_LOCKED', 'REMOVE_ONLY_NOT_STARTED']),
    );
    expect(codes([op({ op: 'update_milestone', ref: 'M1', title: 'x' })])).toContain(
      'COMPLETED_LOCKED',
    );
    expect(codes([op({ op: 'create_task', title: 'x', milestoneRef: 'M1' })])).toContain(
      'MILESTONE_COMPLETED',
    );
  });

  it('removals only for not-started tasks', () => {
    expect(codes([op({ op: 'propose_remove_task', ref: 'T3' })])).toContain(
      'REMOVE_ONLY_NOT_STARTED',
    );
    expect(codes([op({ op: 'propose_remove_task', ref: 'T2' })])).toEqual([]);
  });

  it('unknown aliases, no-op updates, duplicates, dates past the target, bad new refs', () => {
    expect(codes([op({ op: 'update_task', ref: 'T99', title: 'x' })])).toContain('UNKNOWN_TASK');
    expect(codes([op({ op: 'update_task', ref: 'T2' })])).toContain('NO_CHANGE');
    expect(
      codes([
        op({ op: 'update_task', ref: 'T2', title: 'a' }),
        op({ op: 'update_task', ref: 'T2', priority: 'low' }),
      ]),
    ).toContain('DUPLICATE_TARGET');
    expect(codes([op({ op: 'update_task', ref: 'T2', dueOffsetDays: 31 })])).toContain(
      'DUE_OUTSIDE_TRACKER',
    );
    expect(codes([op({ op: 'create_task', title: 'x', milestoneRef: 'NM9' })])).toContain(
      'UNKNOWN_MILESTONE',
    );
    expect(codes([op({ op: 'create_milestone', ref: 'M7', title: 'x' })])).toContain(
      'NEW_MILESTONE_REF',
    );
    expect(codes([op({ op: 'create_task' })])).toContain('TITLE_REQUIRED');
    expect(
      validateModification(
        { summary: 's', operations: [op({ op: 'update_task', ref: 'T2', dueOffsetDays: 999 })] },
        { ...ctx, maxOffset: null },
      ),
    ).toEqual([]);
  });
});
