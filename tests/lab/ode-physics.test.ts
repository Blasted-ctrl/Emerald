import { MAX_ODE_STEPS, rk4Step, solveOde, trajectory2d } from '@/features/lab/engines/ode';
import {
  analyzeCircuit,
  analyzeMsd,
  circuitExact,
  circuitWindow,
  classifyDamping,
  msdEnergy,
  msdExact,
  rlcOvershoot,
  simulateCircuit,
  simulateMsd,
} from '@/features/lab/engines/physics';

describe('RK4', () => {
  it("matches y' = -k y to O(h^4)", () => {
    const k = 0.8;
    const sol = solveOde((_, y) => [-k * y[0]!], [1], 0, 5, 0.01);
    const last = sol.y[sol.y.length - 1]![0]!;
    expect(sol.t[sol.t.length - 1]).toBeCloseTo(5, 12);
    expect(Math.abs(last - Math.exp(-k * 5))).toBeLessThan(1e-10);
    // Halving h cuts the error by about 2^4.
    const e1 = Math.abs(solveOde((_, y) => [-y[0]!], [1], 0, 2, 0.2).y.at(-1)![0]! - Math.exp(-2));
    const e2 = Math.abs(solveOde((_, y) => [-y[0]!], [1], 0, 2, 0.1).y.at(-1)![0]! - Math.exp(-2));
    expect(e1 / e2).toBeGreaterThan(12);
    expect(e1 / e2).toBeLessThan(20);
  });

  it('keeps harmonic-oscillator energy drift tiny over 20 periods', () => {
    const sol = solveOde((_, s) => [s[1]!, -s[0]!], [1, 0], 0, 40 * Math.PI, 0.01);
    const [x, v] = sol.y.at(-1)!;
    const energy = 0.5 * (x! * x! + v! * v!);
    // RK4 damps this oscillator by about h^6/72 of its energy per step.
    expect(Math.abs(energy - 0.5) / 0.5).toBeLessThan(1e-8);
    expect(x).toBeCloseTo(1, 6);
  });

  it('runs backwards and stops on blow-up', () => {
    const back = solveOde((_, y) => [y[0]!], [1], 0, -1, 0.01);
    expect(back.y.at(-1)![0]).toBeCloseTo(Math.exp(-1), 9);
    const blow = solveOde((_, y) => [y[0]! * y[0]!], [1], 0, 2, 0.01, { bound: 1e6 });
    expect(blow.stopped).toBe(true);
    // The exact solution 1/(1 - t) blows up at t = 1.
    expect(blow.t.at(-1)!).toBeLessThan(1.05);
  });

  it('never takes more than MAX_ODE_STEPS steps', () => {
    const sol = solveOde((_, s) => [s[1]!, -s[0]!], [1, 0], 0, 1000, 1e-5);
    expect(sol.t.length).toBe(MAX_ODE_STEPS + 1);
    expect(sol.t.at(-1)).toBeCloseTo(1000, 9);
  });

  it('takes single steps and 2D trajectories', () => {
    expect(rk4Step((_, y) => [1], 0, [0], 0.5)).toEqual([0.5]);
    const pts = trajectory2d((x, y) => [-y, x], 1, 0, Math.PI, 0.001, 10);
    expect(pts.at(-2)).toBeCloseTo(-1, 6);
    expect(pts.at(-1)).toBeCloseTo(0, 6);
  });
});

describe('mass-spring-damper', () => {
  it('classifies damping from zeta', () => {
    expect(classifyDamping(0)).toBe('undamped');
    expect(classifyDamping(0.3)).toBe('underdamped');
    expect(classifyDamping(1)).toBe('critical');
    expect(classifyDamping(1 + 1e-9)).toBe('critical');
    expect(classifyDamping(2)).toBe('overdamped');
    const a = analyzeMsd({ m: 1, c: 4, k: 4 });
    expect(a.wn).toBe(2);
    expect(a.zeta).toBe(1);
    expect(a.type).toBe('critical');
    expect(analyzeMsd({ m: 2, c: 1, k: 8 }).wd).toBeCloseTo(2 * Math.sqrt(1 - (1 / 8) ** 2), 12);
  });

  it.each([
    ['underdamped', { m: 1, c: 0.6, k: 4, x0: 1, v0: 0 }],
    ['critical', { m: 1, c: 4, k: 4, x0: 1, v0: -1 }],
    ['overdamped', { m: 1, c: 10, k: 4, x0: -0.5, v0: 2 }],
    ['undamped', { m: 0.5, c: 0, k: 2, x0: 0, v0: 1 }],
  ])('RK4 matches the %s analytic solution', (_, p) => {
    const sim = simulateMsd(p, 10, 0.01);
    let worst = 0;
    sim.t.forEach((t, i) => (worst = Math.max(worst, Math.abs(sim.x[i]! - msdExact(p, t)))));
    expect(worst).toBeLessThan(1e-6);
    expect(msdExact(p, 0)).toBeCloseTo(p.x0, 12);
  });

  it('loses energy only when damped', () => {
    const p = { m: 1, c: 0, k: 9, x0: 1, v0: 0 };
    const sim = simulateMsd(p, 20, 0.005);
    const e0 = msdEnergy(p, p.x0, p.v0);
    expect(Math.abs(msdEnergy(p, sim.x.at(-1)!, sim.v.at(-1)!) - e0) / e0).toBeLessThan(1e-8);
    const d = { ...p, c: 1 };
    const sd = simulateMsd(d, 20, 0.005);
    expect(msdEnergy(d, sd.x.at(-1)!, sd.v.at(-1)!)).toBeLessThan(e0 * 1e-3);
  });
});

describe('circuits', () => {
  const p = { R: 1, L: 2, C: 100, V: 5 };

  it('RC: tau = RC and 63.2 % at one time constant', () => {
    const a = analyzeCircuit('rc', p);
    expect(a.tau).toBe(100);
    expect(circuitExact('rc', p, a.tau!) / p.V).toBeCloseTo(1 - Math.exp(-1), 12);
    expect(circuitExact('rc', p, -1)).toBe(0);
    expect(circuitWindow('rc', p)).toBe(600);
    const sim = simulateCircuit('rc', p, 600, 0.4);
    sim.t.forEach((t, i) => expect(Math.abs(sim.y[i]! - circuitExact('rc', p, t))).toBeLessThan(1e-9));
  });

  it('RL: tau = L/R and final current V/R', () => {
    const a = analyzeCircuit('rl', p);
    expect(a.tau).toBe(2);
    expect(circuitExact('rl', p, 1e6)).toBeCloseTo(5, 12);
    const sim = simulateCircuit('rl', p, 12, 0.01);
    expect(Math.abs(sim.y.at(-1)! - circuitExact('rl', p, 12))).toBeLessThan(1e-9);
  });

  it('RLC: natural frequency, damping ratio and step response', () => {
    const q = { R: 0.2, L: 1, C: 10, V: 5 };
    const a = analyzeCircuit('rlc', q);
    expect(a.w0).toBeCloseTo(1 / Math.sqrt(10), 12);
    expect(a.zeta).toBeCloseTo(0.1 * Math.sqrt(10), 12);
    expect(a.type).toBe('underdamped');
    expect(circuitExact('rlc', q, 0)).toBeCloseTo(0, 12);
    const T = circuitWindow('rlc', q);
    const sim = simulateCircuit('rlc', q, T, T / 4000);
    let worst = 0;
    let peak = 0;
    sim.t.forEach((t, i) => {
      worst = Math.max(worst, Math.abs(sim.y[i]! - circuitExact('rlc', q, t)));
      peak = Math.max(peak, sim.y[i]!);
    });
    expect(worst).toBeLessThan(1e-7);
    expect(peak / q.V - 1).toBeCloseTo(rlcOvershoot(q), 3);
    expect(analyzeCircuit('rlc', { ...q, R: 2 * Math.sqrt(q.L / q.C) }).type).toBe('critical');
    expect(analyzeCircuit('rlc', { ...q, R: 2 }).type).toBe('overdamped');
    expect(rlcOvershoot({ ...q, R: 2 })).toBe(0);
  });
});
