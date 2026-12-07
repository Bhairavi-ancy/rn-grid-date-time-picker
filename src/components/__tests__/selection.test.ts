import { describe, expect, it } from '@jest/globals';
import { bandRuns, firstSelectedDay, selectionOf } from '../calendar/selection';

const d = (day: number, month = 10) => {
  return { year: 2026, month, day };
};

describe('calendar selection', () => {
  it('single: only the picked day is selected', () => {
    const sel = { kind: 'single' as const, day: d(21) };
    expect(selectionOf(sel, d(21))).toEqual({ selected: true, role: null });
    expect(selectionOf(sel, d(22))).toEqual({ selected: false, role: null });
    expect(firstSelectedDay({ kind: 'single', day: null })).toBeNull();
  });

  it('range: start, middle band and end; one day alone is "single"', () => {
    const sel = { kind: 'range' as const, from: d(20), to: d(23) };
    expect(selectionOf(sel, d(20)).role).toBe('start');
    expect(selectionOf(sel, d(21))).toEqual({
      selected: false,
      role: 'middle',
    });
    expect(selectionOf(sel, d(23)).role).toBe('end');
    expect(selectionOf(sel, d(24)).role).toBeNull();
    expect(
      selectionOf({ kind: 'range', from: d(20), to: null }, d(20)).role
    ).toBe('single');
    expect(
      selectionOf({ kind: 'range', from: d(20), to: d(20) }, d(20)).role
    ).toBe('single');
    expect(firstSelectedDay({ kind: 'range', from: null, to: d(5) })).toEqual(
      d(5)
    );
  });

  it('multiple: neighbouring days join into a band only when asked', () => {
    const days = [d(30, 9), d(1), d(2), d(5)];
    expect(selectionOf({ kind: 'multiple', days }, d(1))).toEqual({
      selected: true,
      role: null,
    });
    const joined = { kind: 'multiple' as const, days, joinConsecutive: true };
    expect(selectionOf(joined, d(30, 9)).role).toBe('start'); // across the month end
    expect(selectionOf(joined, d(1)).role).toBe('middle');
    expect(selectionOf(joined, d(2)).role).toBe('end');
    expect(selectionOf(joined, d(5)).role).toBeNull();
    expect(selectionOf(joined, d(3)).selected).toBe(false);
  });

  it('band runs: one per stretch, starts and ends at the middle of their day', () => {
    // Start mid-week, runs to the week's edge.
    expect(
      bandRuns([null, null, 'start', 'middle', 'middle', 'middle', 'middle'])
    ).toEqual([{ from: 2.5, to: 7 }]);
    // Whole week in the middle of a range.
    expect(bandRuns(Array(7).fill('middle'))).toEqual([{ from: 0, to: 7 }]);
    // Ends mid-week.
    expect(bandRuns(['middle', 'end', null, null, null, null, null])).toEqual([
      { from: 0, to: 1.5 },
    ]);
    // An end on the week's first day, a start on its last: half cells.
    expect(bandRuns(['end', null, null, null, null, null, 'start'])).toEqual([
      { from: 0, to: 0.5 },
      { from: 6.5, to: 7 },
    ]);
    // Joined multiple days: two stretches in one week.
    expect(
      bandRuns(['start', 'end', null, 'start', 'middle', 'end', null])
    ).toEqual([
      { from: 0.5, to: 1.5 },
      { from: 3.5, to: 5.5 },
    ]);
    // Hidden outside days (undefined) cut the band; single days have none.
    expect(
      bandRuns([undefined, undefined, 'middle', 'end', 'single', null, null])
    ).toEqual([{ from: 2, to: 3.5 }]);
    expect(bandRuns(Array(7).fill(null))).toEqual([]);
  });
});
