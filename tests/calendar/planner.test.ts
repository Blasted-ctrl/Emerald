/**
 * @jest-environment node
 */
import { firstFreeSlot, planSlots, sessionsFor } from '@/features/planner/slots';

const at = (m: number, d: number, h = 0, min = 0) => new Date(2026, m - 1, d, h, min).getTime();
const hm = (ts: number) => `${new Date(ts).getMonth() + 1}/${new Date(ts).getDate()} ${new Date(ts).getHours()}:${String(new Date(ts).getMinutes()).padStart(2, '0')}`;

describe('study plan slots', () => {
  const base = { windowStart: 17 * 60, windowEnd: 22 * 60, sessionMinutes: 60, buffer: 15 };

  it('takes the first free gap in the window, keeping a buffer around busy items', () => {
    const busy = [{ start: at(12, 3, 16, 30), end: at(12, 3, 18, 0) }];
    const slot = firstFreeSlot(at(12, 3), { ...base, busy, from: at(12, 1) });
    expect(hm(slot!.start)).toBe('12/3 18:15');
    expect(slot!.end - slot!.start).toBe(3_600_000);
  });

  it('returns null when the window is full and never starts before now', () => {
    expect(firstFreeSlot(at(12, 3), { ...base, busy: [{ start: at(12, 3, 16), end: at(12, 3, 22) }], from: at(12, 1) })).toBeNull();
    const slot = firstFreeSlot(at(12, 3), { ...base, busy: [], from: at(12, 3, 19, 5) });
    expect(hm(slot!.start)).toBe('12/3 19:15');
  });

  it('spreads sessions over allowed days before the exam, ending with the day before', () => {
    const slots = planSlots({
      ...base,
      from: at(12, 2, 9),
      examAt: at(12, 16, 9),
      days: [1, 2, 3, 4, 5], // weekdays
      sessions: 4,
      busy: [],
    });
    expect(slots.map((s) => hm(s.start))).toEqual(['12/2 17:00', '12/7 17:00', '12/10 17:00', '12/15 17:00']);
  });

  it('uses every free day when asked for more sessions than days', () => {
    const slots = planSlots({ ...base, from: at(12, 2, 9), examAt: at(12, 5, 9), days: [0, 1, 2, 3, 4, 5, 6], sessions: 10, busy: [] });
    expect(slots.map((s) => hm(s.start))).toEqual(['12/2 17:00', '12/3 17:00', '12/4 17:00']);
  });

  it('skips days that are fully booked', () => {
    const busy = [{ start: at(12, 3, 12), end: at(12, 3, 23) }];
    const slots = planSlots({ ...base, from: at(12, 2, 9), examAt: at(12, 5, 9), days: [0, 1, 2, 3, 4, 5, 6], sessions: 3, busy });
    expect(slots.map((s) => hm(s.start))).toEqual(['12/2 17:00', '12/4 17:00']);
  });

  it('plans nothing when the exam is today or no days are allowed', () => {
    expect(planSlots({ ...base, from: at(12, 2, 9), examAt: at(12, 2, 15), days: [3], sessions: 2, busy: [] })).toEqual([]);
    expect(planSlots({ ...base, from: at(12, 2, 9), examAt: at(12, 20, 9), days: [], sessions: 2, busy: [] })).toEqual([]);
  });

  it('turns hours per week into a session count', () => {
    expect(sessionsFor(at(12, 2), at(12, 16), 3, 60)).toBe(6);
    expect(sessionsFor(at(12, 2), at(12, 3), 1, 90)).toBe(1);
  });
});

describe('study plan topics', () => {
  jest.mock('@/database/client', () => ({ db: () => null }));
  jest.mock('@/services/ai/client', () => ({ requestJson: jest.fn() }));
  jest.mock('@/services/ai/material', () => ({ buildMaterial: jest.fn(), CITATION_RULES: '' }));
  const slot = (d: number) => ({ start: at(12, d, 18), end: at(12, d, 19) });

  it('rotates weak topics and ends with a timed practice run', () => {
    const { fallbackSessions } = jest.requireActual('@/features/planner/topics') as typeof import('@/features/planner/topics');
    const weak = [
      { topic: 'Eigenvalues', answered: 4, correct: 1, earned: 1, possible: 4, accuracy: 0.25, lastAt: 0 },
      { topic: 'Determinants', answered: 3, correct: 2, earned: 2, possible: 3, accuracy: 0.66, lastAt: 0 },
    ];
    const s = fallbackSessions([slot(3), slot(5), slot(7), slot(9)], 'Midterm', weak);
    expect(s.map((x) => x.title)).toEqual(['Review: Eigenvalues', 'Review: Determinants', 'Review: Eigenvalues', 'Final review: Midterm']);
    const plain = fallbackSessions([slot(3), slot(5), slot(7), slot(9)], 'Midterm', []);
    expect(plain.map((x) => x.title)).toEqual(['First pass through the material', 'Practice problems', 'Mixed review', 'Final review: Midterm']);
  });

  it('keeps AI titles only for valid session indexes and fills the rest', () => {
    const { fallbackSessions, mergeAiPlan } = jest.requireActual('@/features/planner/topics') as typeof import('@/features/planner/topics');
    const slots = [slot(3), slot(5)];
    const merged = mergeAiPlan(
      slots,
      { summary: ' Plan ', sessions: [{ index: 1, title: ' Laplace ', focus: 'x' }, { index: 7, title: 'bad', focus: '' }, { index: 0, title: '  ', focus: '' }] },
      fallbackSessions(slots, 'Midterm', []),
    );
    expect(merged.summary).toBe('Plan');
    expect(merged.sessions.map((s) => s.title)).toEqual(['First pass through the material', 'Laplace']);
    expect(merged.sessions[1]!.start).toBe(slots[1]!.start);
  });
});
