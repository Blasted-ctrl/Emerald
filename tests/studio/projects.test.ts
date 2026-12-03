/**
 * @jest-environment node
 */
import {
  checkAnswer,
  completeProject,
  confirmMilestone,
  currentMilestone,
  emptyProjectState,
  milestoneStatus,
  parseNumber,
  parseProjectState,
  projectEvidence,
  projectProgress,
  revealHint,
  setReflection,
  submitTest,
} from '@/features/studio/projects/progress';
import type { ProjectContent } from '@/features/studio/validate/explore';

const project: ProjectContent = {
  title: 'PID simulation',
  summary: '',
  language: 'Python',
  objectives: [],
  prerequisites: [],
  constraints: [],
  milestones: [
    {
      title: 'Plant',
      goal: '',
      instructions: 'Model the plant.',
      hints: ['Start from Newton.', 'x″ = u − c x′.'],
      tests: [
        { kind: 'numeric', description: 'x after 1 s', input: 'u = 1', expected: '0.5', tolerance: 0.01 },
        { kind: 'exact', description: 'State order', input: '', expected: 'x v', tolerance: 0 },
      ],
    },
    { title: 'Controller', goal: '', instructions: 'Add P.', hints: ['Error = target − x.'], tests: [{ kind: 'check', description: 'It settles', input: '', expected: '', tolerance: 0 }] },
    { title: 'Tune', goal: '', instructions: 'Tune it.', hints: [], tests: [] },
  ],
  reflection: ['What did the integral term change?'],
  extensions: [],
  labExperimentId: null,
  conceptId: 'c1',
};

describe('checking answers', () => {
  it('reads numbers the way people type them', () => {
    expect(parseNumber(' 0,5 ')).toBe(0.5);
    expect(parseNumber('+1.2e-3')).toBe(0.0012);
    expect(parseNumber('.5')).toBe(0.5);
    expect(parseNumber('1 000')).toBe(1000);
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber('1.2.3')).toBeNull();
    expect(parseNumber('')).toBeNull();
  });

  it('compares numbers within the tolerance and explains misses', () => {
    const t = project.milestones[0]!.tests[0]!;
    expect(checkAnswer(t, '0.505').passed).toBe(true);
    const miss = checkAnswer(t, '0.6');
    expect(miss.passed).toBe(false);
    expect(miss.message).toMatch(/Off by 0.1/);
    expect(checkAnswer(t, 'half').message).toMatch(/Enter a number/);
  });

  it('compares exact output ignoring extra spaces only', () => {
    const t = project.milestones[0]!.tests[1]!;
    expect(checkAnswer(t, '  x   v ').passed).toBe(true);
    expect(checkAnswer(t, 'X V').passed).toBe(false);
  });
});

describe('milestones', () => {
  it('unlocks milestones in order', () => {
    let s = emptyProjectState(project);
    expect([0, 1, 2].map((i) => milestoneStatus(project, s, i))).toEqual(['active', 'locked', 'locked']);
    expect(submitTest(project, s, 1, 0, 'yes').outcome.message).toMatch(/earlier/);
    s = submitTest(project, s, 0, 0, '0.5').state;
    expect(milestoneStatus(project, s, 0)).toBe('active');
    s = submitTest(project, s, 0, 1, 'x v').state;
    expect([0, 1, 2].map((i) => milestoneStatus(project, s, i))).toEqual(['done', 'active', 'locked']);
    expect(currentMilestone(project, s)).toBe(1);
  });

  it('counts attempts and first-try passes, and never un-passes', () => {
    let s = emptyProjectState(project);
    s = submitTest(project, s, 0, 0, '0.9').state;
    s = submitTest(project, s, 0, 0, '0.5').state;
    expect(s.milestones[0]!.results[0]).toEqual({ answer: '0.5', passed: true, attempts: 2, firstTry: false });
    const again = submitTest(project, s, 0, 0, 'wrong');
    expect(again.state).toBe(s);
    expect(again.outcome.passed).toBe(true);
  });

  it('reveals hints one at a time, only on the open milestone', () => {
    let s = emptyProjectState(project);
    expect(revealHint(project, s, 1)).toBe(s);
    s = revealHint(project, s, 0);
    s = revealHint(project, s, 0);
    s = revealHint(project, s, 0);
    expect(s.milestones[0]!.hints).toBe(2);
  });

  it('lets milestones without checks be marked done, but not while locked', () => {
    let s = emptyProjectState(project);
    expect(confirmMilestone(project, s, 2, true)).toBe(s);
    expect(confirmMilestone(project, s, 0, true)).toBe(s);
    s = submitTest(project, s, 0, 0, '0.5').state;
    s = submitTest(project, s, 0, 1, 'x v').state;
    s = submitTest(project, s, 1, 0, 'yes').state;
    s = confirmMilestone(project, s, 2, true);
    expect(projectProgress(project, s).allMilestonesDone).toBe(true);
  });

  it('completes only with every milestone done and the reflection answered', () => {
    let s = emptyProjectState(project);
    s = revealHint(project, s, 0);
    s = submitTest(project, s, 0, 0, '0.4').state;
    s = submitTest(project, s, 0, 0, '0.5').state;
    s = submitTest(project, s, 0, 1, 'x v').state;
    s = submitTest(project, s, 1, 0, 'yes').state;
    s = confirmMilestone(project, s, 2, true);
    expect(completeProject(project, s, 1000)).toBe(s);
    s = setReflection(s, 0, 'It removed the steady-state error.');
    const p = projectProgress(project, s);
    expect(p).toMatchObject({ done: 3, total: 3, hintsUsed: 1, hintsAvailable: 3, checksPassed: 3, checksTotal: 3, firstTry: 1, valueChecks: 2, canComplete: true });
    s = completeProject(project, s, 1000);
    expect(s.completedAt).toBe(1000);
    expect(projectProgress(project, s).canComplete).toBe(false);
    expect(projectEvidence(project, s)).toEqual({ outcome: 0.5, independent: false, hintsUsed: 1 });
  });

  it('gives no evidence before completion', () => {
    expect(projectEvidence(project, emptyProjectState(project))).toBeNull();
  });

  it('reads stored state defensively', () => {
    const s = parseProjectState(
      { milestones: [{ hints: 99, results: { 0: { answer: '0.5', passed: true, attempts: 1, firstTry: true }, 7: { answer: 'x' }, x: 1 } }, 'junk'], reflection: [3], completedAt: 'no' },
      project,
    );
    expect(s.milestones[0]!.hints).toBe(2);
    expect(Object.keys(s.milestones[0]!.results)).toEqual(['0']);
    expect(s.milestones[1]).toEqual({ hints: 0, results: {}, confirmed: false });
    expect(s.reflection).toEqual(['']);
    expect(s.completedAt).toBeNull();
    expect(parseProjectState(null, project)).toEqual(emptyProjectState(project));
  });
});
