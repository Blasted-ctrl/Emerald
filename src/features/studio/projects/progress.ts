import type { ProjectContent, ProjectTest } from '../validate/explore';

/**
 * Build It progress. Pure functions over the project and the learner's
 * state, so the rules are testable and the screen only renders them.
 *
 * - Milestones unlock in order: one is open only when every earlier one is done.
 * - A milestone with checks is done when every check has passed; one without
 *   checks is done when the learner marks it done.
 * - Hints are revealed one at a time and counted (hint reliance is evidence).
 * - The project is complete when every milestone is done and every
 *   reflection prompt has an answer.
 */

export type TestResult = { answer: string; passed: boolean; attempts: number; firstTry: boolean };

export type MilestoneState = { hints: number; results: Record<number, TestResult>; confirmed: boolean };

export type ProjectState = {
  milestones: MilestoneState[];
  reflection: string[];
  completedAt: number | null;
  /** Set once the result was recorded as learning evidence (never twice). */
  evidenceId: string | null;
};

export type MilestoneStatus = 'locked' | 'active' | 'done';

export function emptyProjectState(project: ProjectContent): ProjectState {
  return {
    milestones: project.milestones.map(() => ({ hints: 0, results: {}, confirmed: false })),
    reflection: project.reflection.map(() => ''),
    completedAt: null,
    evidenceId: null,
  };
}

/** Reads stored state defensively; anything that does not fit the project is reset. */
export function parseProjectState(raw: unknown, project: ProjectContent): ProjectState {
  const base = emptyProjectState(project);
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<ProjectState>;
  const ms = Array.isArray(r.milestones) ? r.milestones : [];
  return {
    milestones: base.milestones.map((empty, i) => {
      const m = ms[i] as Partial<MilestoneState> | undefined;
      if (!m || typeof m !== 'object') return empty;
      const max = project.milestones[i]!.hints.length;
      const results: Record<number, TestResult> = {};
      const tests = project.milestones[i]!.tests.length;
      for (const [k, v] of Object.entries(m.results ?? {})) {
        const n = Number(k);
        if (Number.isInteger(n) && n >= 0 && n < tests && v && typeof v === 'object' && typeof v.answer === 'string') {
          results[n] = { answer: v.answer, passed: !!v.passed, attempts: Math.max(1, Number(v.attempts) || 1), firstTry: !!v.firstTry };
        }
      }
      return { hints: Math.min(max, Math.max(0, Math.floor(Number(m.hints) || 0))), results, confirmed: !!m.confirmed };
    }),
    reflection: base.reflection.map((_, i) => (Array.isArray(r.reflection) && typeof r.reflection[i] === 'string' ? r.reflection[i]! : '')),
    completedAt: typeof r.completedAt === 'number' ? r.completedAt : null,
    evidenceId: typeof r.evidenceId === 'string' ? r.evidenceId : null,
  };
}

/** Reads a number the way people type it: spaces, a decimal comma and a leading + are fine. */
export function parseNumber(text: string): number | null {
  const s = text.trim().replace(/\s+/g, '').replace(/^\+/, '');
  if (!s) return null;
  const normal = /^-?\d+,\d+$/.test(s) ? s.replace(',', '.') : s;
  if (!/^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(normal)) return null;
  const n = Number(normal);
  return Number.isFinite(n) ? n : null;
}

export type CheckOutcome = { passed: boolean; message: string };

/** Compares the learner's output with a test, deterministically. */
export function checkAnswer(test: ProjectTest, answer: string): CheckOutcome {
  if (test.kind === 'check') {
    const yes = answer === 'yes';
    return { passed: yes, message: yes ? 'Confirmed.' : 'Not confirmed yet.' };
  }
  if (test.kind === 'numeric') {
    const value = parseNumber(answer);
    if (value == null) return { passed: false, message: 'Enter a number, for example 0.5 or 1.2e-3.' };
    const expected = Number(test.expected);
    const diff = Math.abs(value - expected);
    if (diff <= test.tolerance) return { passed: true, message: 'Matches the expected value.' };
    return { passed: false, message: `Off by ${formatDiff(diff)} (allowed ${formatDiff(test.tolerance)}).` };
  }
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
  const passed = norm(answer) === norm(test.expected);
  return { passed, message: passed ? 'Matches the expected output.' : 'Does not match the expected output yet.' };
}

function formatDiff(n: number): string {
  if (n === 0) return '0';
  return Math.abs(n) >= 1e-3 && Math.abs(n) < 1e5 ? String(Number(n.toPrecision(3))) : n.toExponential(2);
}

export function milestoneDone(project: ProjectContent, state: ProjectState, index: number): boolean {
  const m = project.milestones[index];
  const s = state.milestones[index];
  if (!m || !s) return false;
  if (!m.tests.length) return s.confirmed;
  return m.tests.every((_, t) => s.results[t]?.passed);
}

export function milestoneStatus(project: ProjectContent, state: ProjectState, index: number): MilestoneStatus {
  if (milestoneDone(project, state, index)) return 'done';
  for (let i = 0; i < index; i++) if (!milestoneDone(project, state, i)) return 'locked';
  return 'active';
}

/** The first milestone that is not done, or -1 when all are. */
export function currentMilestone(project: ProjectContent, state: ProjectState): number {
  return project.milestones.findIndex((_, i) => !milestoneDone(project, state, i));
}

const replaceMilestone = (state: ProjectState, index: number, next: MilestoneState): ProjectState => ({
  ...state,
  milestones: state.milestones.map((m, i) => (i === index ? next : m)),
});

/** Records an answer to a test. Locked milestones and finished projects are not changed. */
export function submitTest(project: ProjectContent, state: ProjectState, index: number, test: number, answer: string): { state: ProjectState; outcome: CheckOutcome } {
  const t = project.milestones[index]?.tests[test];
  if (!t) return { state, outcome: { passed: false, message: 'Unknown check.' } };
  if (milestoneStatus(project, state, index) === 'locked') return { state, outcome: { passed: false, message: 'Finish the earlier milestones first.' } };
  const outcome = checkAnswer(t, answer);
  const m = state.milestones[index]!;
  const prev = m.results[test];
  if (prev?.passed) return { state, outcome: { passed: true, message: 'Already passed.' } };
  const attempts = (prev?.attempts ?? 0) + 1;
  const result: TestResult = { answer, passed: outcome.passed, attempts, firstTry: outcome.passed && attempts === 1 };
  return { state: replaceMilestone(state, index, { ...m, results: { ...m.results, [test]: result } }), outcome };
}

/** Shows the next hint of an open milestone. */
export function revealHint(project: ProjectContent, state: ProjectState, index: number): ProjectState {
  const m = state.milestones[index];
  const max = project.milestones[index]?.hints.length ?? 0;
  if (!m || m.hints >= max || milestoneStatus(project, state, index) !== 'active') return state;
  return replaceMilestone(state, index, { ...m, hints: m.hints + 1 });
}

/** Marks a milestone without checks as done (milestones with checks finish by passing them). */
export function confirmMilestone(project: ProjectContent, state: ProjectState, index: number, done: boolean): ProjectState {
  const m = state.milestones[index];
  if (!m || project.milestones[index]!.tests.length) return state;
  if (done && milestoneStatus(project, state, index) === 'locked') return state;
  return replaceMilestone(state, index, { ...m, confirmed: done });
}

export function setReflection(state: ProjectState, index: number, text: string): ProjectState {
  if (index < 0 || index >= state.reflection.length) return state;
  return { ...state, reflection: state.reflection.map((r, i) => (i === index ? text.slice(0, 4000) : r)) };
}

export type ProjectProgress = {
  done: number;
  total: number;
  hintsUsed: number;
  hintsAvailable: number;
  checksPassed: number;
  checksTotal: number;
  /** Checks passed on the first attempt, out of checks with a value to compare. */
  firstTry: number;
  valueChecks: number;
  allMilestonesDone: boolean;
  reflectionDone: boolean;
  canComplete: boolean;
};

export function projectProgress(project: ProjectContent, state: ProjectState): ProjectProgress {
  let done = 0;
  let hintsUsed = 0;
  let hintsAvailable = 0;
  let checksPassed = 0;
  let checksTotal = 0;
  let firstTry = 0;
  let valueChecks = 0;
  project.milestones.forEach((m, i) => {
    const s = state.milestones[i]!;
    if (milestoneDone(project, state, i)) done++;
    hintsUsed += s.hints;
    hintsAvailable += m.hints.length;
    m.tests.forEach((t, j) => {
      checksTotal++;
      const r = s.results[j];
      if (r?.passed) checksPassed++;
      if (t.kind !== 'check') {
        valueChecks++;
        if (r?.firstTry) firstTry++;
      }
    });
  });
  const allMilestonesDone = done === project.milestones.length;
  const reflectionDone = state.reflection.every((r) => r.trim().length >= 3);
  return {
    done,
    total: project.milestones.length,
    hintsUsed,
    hintsAvailable,
    checksPassed,
    checksTotal,
    firstTry,
    valueChecks,
    allMilestonesDone,
    reflectionDone,
    canComplete: allMilestonesDone && reflectionDone && state.completedAt == null,
  };
}

export function completeProject(project: ProjectContent, state: ProjectState, now: number): ProjectState {
  return projectProgress(project, state).canComplete ? { ...state, completedAt: now } : state;
}

/**
 * The learning evidence a completed project supports: the share of value
 * checks passed first time (1 when there were none), independent only when
 * no hint was used. A procedure, not transfer: the project's steps were laid
 * out for the learner.
 */
export function projectEvidence(project: ProjectContent, state: ProjectState): { outcome: number; independent: boolean; hintsUsed: number } | null {
  if (state.completedAt == null) return null;
  const p = projectProgress(project, state);
  const outcome = p.valueChecks ? p.firstTry / p.valueChecks : 1;
  return { outcome: Math.round(outcome * 100) / 100, independent: p.hintsUsed === 0, hintsUsed: p.hintsUsed };
}
