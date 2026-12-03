/**
 * @jest-environment node
 */
import { DIAGNOSES, step, STUCK_QUESTIONS, type Answer } from '@/features/stuck/diagnose';
import { ERROR_TYPES } from '@/features/knowledge/model/types';

const fine = (n: number): Answer[] => STUCK_QUESTIONS.slice(0, n).map((q) => q.fine);

describe('why am I stuck', () => {
  it('starts with comprehension and asks one question at a time', () => {
    const r = step({ answers: [] });
    expect('question' in r && r.question.cause).toBe('comprehension');
    const r2 = step({ answers: fine(1) });
    expect('question' in r2 && r2.question.cause).toBe('notation');
  });

  it('stops at the first obstacle', () => {
    const r = step({ answers: [...fine(4), 'no'] });
    expect('done' in r && r.diagnosis?.cause).toBe('strategy');
  });

  it('treats not sure as the obstacle', () => {
    const r = step({ answers: [...fine(1), 'unsure'] });
    expect('done' in r && r.diagnosis?.cause).toBe('notation');
  });

  it('reads the transfer question the other way round', () => {
    const last = STUCK_QUESTIONS.length - 1;
    expect(step({ answers: [...fine(last), 'yes'] })).toMatchObject({ done: true, diagnosis: { cause: 'transfer' } });
    expect(step({ answers: [...fine(last), 'no'] })).toEqual({ done: true, diagnosis: null });
  });

  it('has a usable diagnosis for every question', () => {
    for (const q of STUCK_QUESTIONS) {
      const d = DIAGNOSES[q.cause];
      expect(d.actions.length).toBeGreaterThan(0);
      expect(ERROR_TYPES).toContain(d.errorType);
    }
  });
});
