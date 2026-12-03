/**
 * @jest-environment node
 */
import { calibrate, confidenceToChance, describeCalibration } from '@/features/knowledge/model';

import { ev } from './helpers';

describe('confidence calibration', () => {
  it('maps confidence 1..5 to 10..90%', () => {
    expect([1, 2, 3, 4, 5].map(confidenceToChance).map((x) => Math.round(x * 100))).toEqual([10, 30, 50, 70, 90]);
  });

  it('needs at least three ratings', () => {
    const c = calibrate([ev({ confidence: 5, outcome: 0 }), ev({ confidence: 5, outcome: 0 })]);
    expect(c.label).toBe('insufficient');
    expect(describeCalibration(c)[0]).toMatch(/2 of 3/);
    expect(describeCalibration(calibrate([ev()]))[0]).toMatch(/No confidence ratings yet/);
  });

  it('detects overconfidence', () => {
    const c = calibrate([ev({ confidence: 5, outcome: 0 }), ev({ confidence: 5, outcome: 1 }), ev({ confidence: 4, outcome: 0 })]);
    expect(c.label).toBe('overconfident');
    expect(c.bias!).toBeGreaterThan(0.15);
    expect(describeCalibration(c)[0]).toMatch(/confidence ran higher than results/);
  });

  it('detects underconfidence', () => {
    const c = calibrate([ev({ confidence: 1, outcome: 1 }), ev({ confidence: 2, outcome: 1 }), ev({ confidence: 2, outcome: 0.8 })]);
    expect(c.label).toBe('underconfident');
    expect(describeCalibration(c)[0]).toMatch(/results ran higher/);
  });

  it('calls matching confidence calibrated and computes a Brier score', () => {
    const c = calibrate([ev({ confidence: 5, outcome: 1 }), ev({ confidence: 1, outcome: 0 }), ev({ confidence: 3, outcome: 0.5 })]);
    expect(c.label).toBe('calibrated');
    expect(c.brier!).toBeCloseTo((0.01 + 0.01 + 0) / 3, 6);
  });

  it('ignores unrated evidence for calibration', () => {
    const c = calibrate([ev(), ev(), ev(), ev({ confidence: 3, outcome: 1 })]);
    expect(c.rated).toBe(1);
  });

  it('describes hint reliance', () => {
    const c = calibrate([ev({ hintsUsed: 1, outcome: 1 }), ev({ independent: false, outcome: 1 }), ev({ outcome: 0 }), ev({ outcome: 1 })]);
    expect(c.hints.helpedShare).toBe(0.5);
    expect(c.hints.withHelp.rate).toBe(1);
    expect(c.hints.withoutHelp.rate).toBe(0.5);
    expect(describeCalibration(c).join(' ')).toMatch(/50% of attempts used hints or help \(success 100% with help, 50% without\)/);
  });

  it('reports a procedural vs conceptual gap only with enough attempts on both sides', () => {
    const ahead = calibrate([
      ev({ kind: 'procedure' }),
      ev({ kind: 'procedure' }),
      ev({ kind: 'explanation', outcome: 0 }),
      ev({ kind: 'explanation', outcome: 1 }),
    ]);
    expect(ahead.gap.label).toBe('procedural_ahead');
    expect(describeCalibration(ahead).join(' ')).toMatch(/Procedure attempts succeed more often/);
    expect(calibrate([ev({ kind: 'procedure' }), ev({ kind: 'explanation', outcome: 0 })]).gap.label).toBe('insufficient');
    const even = calibrate([ev({ kind: 'strategy' }), ev({ kind: 'procedure' }), ev({ kind: 'modeling' }), ev({ kind: 'interpretation' })]);
    expect(even.gap.label).toBe('even');
    const conceptual = calibrate([ev({ kind: 'procedure', outcome: 0 }), ev({ kind: 'procedure', outcome: 0 }), ev({ kind: 'explanation' }), ev({ kind: 'modeling' })]);
    expect(conceptual.gap.label).toBe('conceptual_ahead');
  });

  it('never uses diagnostic words', () => {
    const lines = describeCalibration(calibrate([ev({ confidence: 5, outcome: 0 }), ev({ confidence: 5, outcome: 0 }), ev({ confidence: 5, outcome: 0 })]));
    expect(lines.join(' ')).not.toMatch(/weak|bad|poor|disorder|deficit/i);
  });
});
