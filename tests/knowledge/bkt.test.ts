/**
 * @jest-environment node
 */
import {
  BKT_PRIORS,
  bktStep,
  emissionFor,
  estimateConcept,
  pKnown,
  pKnownTrace,
  uncertainty,
  uncertaintyBand,
} from '@/features/knowledge/model';

import { DAY, T0, ev } from './helpers';

describe('BKT update', () => {
  it('has documented priors', () => {
    expect(BKT_PRIORS).toEqual({ pL0: 0.2, pT: 0.1, pG: 0.2, pS: 0.1 });
  });

  it('returns null with no evidence: unassessed is not a low score', () => {
    expect(pKnown([])).toBeNull();
    const est = estimateConcept([], 0, T0);
    expect(est.pKnown).toBeNull();
    expect(est.level).toBe('unexplored');
    expect(est.band).toBe('none');
  });

  it('matches a hand-computed step', () => {
    // p=0.2, g=0.2, s=0.1, t=0.1, correct:
    // post = 0.2*0.9 / (0.2*0.9 + 0.8*0.2) = 0.18/0.34 = 0.5294; next = post + (1-post)*0.1 = 0.5765
    const next = bktStep(0.2, 1, { guess: 0.2, slip: 0.1, transit: 0.1 });
    expect(next).toBeCloseTo(0.5765, 3);
    // wrong: post = 0.2*0.1 / (0.02 + 0.8*0.8) = 0.02/0.66 = 0.0303; next = 0.1273
    expect(bktStep(0.2, 0, { guess: 0.2, slip: 0.1, transit: 0.1 })).toBeCloseTo(0.1273, 3);
  });

  it('treats partial outcomes as a mix of the two posteriors', () => {
    const em = { guess: 0.2, slip: 0.1, transit: 0 };
    const right = bktStep(0.4, 1, em);
    const wrong = bktStep(0.4, 0, em);
    expect(bktStep(0.4, 0.5, em)).toBeCloseTo((right + wrong) / 2, 10);
  });

  it('rises with successes and falls with failures', () => {
    const up = pKnown([ev(), ev({ occurredAt: T0 + 1 }), ev({ occurredAt: T0 + 2 })])!;
    const down = pKnown([ev({ outcome: 0 }), ev({ outcome: 0, occurredAt: T0 + 1 })])!;
    expect(up).toBeGreaterThan(0.85);
    expect(down).toBeLessThan(BKT_PRIORS.pL0);
  });

  it('orders evidence by time, not by input order', () => {
    const a = ev({ outcome: 0, occurredAt: T0 });
    const b = ev({ outcome: 1, occurredAt: T0 + DAY });
    expect(pKnown([b, a])).toBeCloseTo(pKnown([a, b])!, 12);
    expect(pKnownTrace([b, a]).map((t) => t.at)).toEqual([T0, T0 + DAY]);
  });

  it('raises guess for hints and help, so assisted success counts for less', () => {
    const plain = emissionFor({ kind: 'procedure', hintsUsed: 0, independent: true, difficulty: null });
    const hinted = emissionFor({ kind: 'procedure', hintsUsed: 2, independent: true, difficulty: null });
    const helped = emissionFor({ kind: 'procedure', hintsUsed: 0, independent: false, difficulty: null });
    expect(plain.guess).toBeCloseTo(0.2);
    expect(hinted.guess).toBeCloseTo(0.4);
    expect(helped.guess).toBeCloseTo(0.4);
    expect(emissionFor({ kind: 'recall', hintsUsed: 9, independent: false, difficulty: null }).guess).toBe(0.6);
    expect(pKnown([ev({ kind: 'procedure', hintsUsed: 2 })])!).toBeLessThan(pKnown([ev({ kind: 'procedure' })])!);
  });

  it('scales slip with difficulty', () => {
    expect(emissionFor({ kind: 'procedure', hintsUsed: 0, independent: true, difficulty: 0 }).slip).toBeCloseTo(0.05);
    expect(emissionFor({ kind: 'procedure', hintsUsed: 0, independent: true, difficulty: null }).slip).toBeCloseTo(0.1);
    expect(emissionFor({ kind: 'procedure', hintsUsed: 0, independent: true, difficulty: 1 }).slip).toBeCloseTo(0.15);
    // A failure on a hard item lowers the estimate less than one on an easy item.
    expect(pKnown([ev(), ev({ outcome: 0, difficulty: 1, occurredAt: T0 + 1 })])!).toBeGreaterThan(
      pKnown([ev(), ev({ outcome: 0, difficulty: 0, occurredAt: T0 + 1 })])!,
    );
  });
});

describe('uncertainty', () => {
  it('is 1 without evidence and shrinks with consistent evidence', () => {
    expect(uncertainty([], T0)).toBe(1);
    const one = uncertainty([ev()], T0);
    const five = uncertainty(Array.from({ length: 5 }, () => ev()), T0);
    const twenty = uncertainty(Array.from({ length: 20 }, () => ev()), T0);
    expect(one).toBeCloseTo(0.816, 2);
    expect(five).toBeCloseTo(0.429, 2);
    expect(twenty).toBeCloseTo(0.15, 2);
  });

  it('grows again as evidence ages', () => {
    const list = Array.from({ length: 5 }, () => ev());
    expect(uncertainty(list, T0 + 180 * DAY)).toBeGreaterThan(uncertainty(list, T0));
  });

  it('counts assisted evidence half', () => {
    const helped = Array.from({ length: 4 }, () => ev({ hintsUsed: 1 }));
    const alone = Array.from({ length: 4 }, () => ev());
    expect(uncertainty(helped, T0)).toBeGreaterThan(uncertainty(alone, T0));
  });

  it('maps to bands', () => {
    expect(uncertaintyBand(1, 0)).toBe('none');
    expect(uncertaintyBand(0.8, 1)).toBe('high');
    expect(uncertaintyBand(0.4, 5)).toBe('moderate');
    expect(uncertaintyBand(0.1, 30)).toBe('low');
  });
});
