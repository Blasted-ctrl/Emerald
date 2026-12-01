import {
  advance,
  elapsedMs,
  pause,
  phaseEndsAt,
  remainingMs,
  resume,
  skipPhase,
  startFocus,
  stop,
} from '@/features/focus/timer';

const MIN = 60_000;
const config = { workMinutes: 25, breakMinutes: 5, longBreakMinutes: 15, cyclesBeforeLongBreak: 2 };
const t0 = 1_700_000_000_000;

function pomodoro() {
  return startFocus({ id: 'f', mode: 'pomodoro', courseId: 'c', goal: ' Laplace ', config, now: t0 });
}

describe('focus timer', () => {
  it('derives elapsed time from timestamps and excludes pauses', () => {
    let s = pomodoro();
    expect(s.goal).toBe('Laplace');
    s = pause(s, t0 + 10 * MIN);
    expect(elapsedMs(s, t0 + 60 * MIN)).toBe(10 * MIN);
    s = resume(s, t0 + 30 * MIN);
    expect(elapsedMs(s, t0 + 35 * MIN)).toBe(15 * MIN);
    expect(remainingMs(s, t0 + 35 * MIN)).toBe(10 * MIN);
    expect(phaseEndsAt(s)).toBe(t0 + 45 * MIN);
  });

  it('records a completed work phase and moves to a break, even if the app slept through it', () => {
    const s = pomodoro();
    const { state, recorded } = advance(s, t0 + 27 * MIN);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ seconds: 25 * 60, startedAt: t0, endedAt: t0 + 25 * MIN, completed: true });
    expect(state.phase).toBe('short_break');
    expect(remainingMs(state, t0 + 27 * MIN)).toBe(3 * MIN);
  });

  it('waits paused for the user after a break ends, and uses long breaks on schedule', () => {
    let { state } = advance(pomodoro(), t0 + 31 * MIN); // work done, break done
    expect(state.phase).toBe('work');
    expect(state.pausedAt).toBe(t0 + 30 * MIN);
    expect(elapsedMs(state, t0 + 90 * MIN)).toBe(0);

    state = resume(state, t0 + 40 * MIN);
    expect(state.workStartedAt).toBe(t0 + 40 * MIN);
    const second = advance(state, t0 + 66 * MIN);
    expect(second.state.phase).toBe('long_break');
    expect(second.recorded[0]!.startedAt).toBe(t0 + 40 * MIN);
  });

  it('does not log very short work when stopped', () => {
    expect(stop(pomodoro(), t0 + 30_000)).toBeNull();
    const rec = stop(pomodoro(), t0 + 12 * MIN);
    expect(rec).toMatchObject({ seconds: 12 * 60, completed: false });
  });

  it('stopwatch never ends on its own and logs the full elapsed time', () => {
    const s = startFocus({ id: 'f', mode: 'stopwatch', courseId: null, goal: '', config, now: t0 });
    expect(advance(s, t0 + 300 * MIN).recorded).toHaveLength(0);
    expect(remainingMs(s, t0)).toBeNull();
    expect(stop(s, t0 + 95 * MIN)).toMatchObject({ seconds: 95 * 60, completed: true });
  });

  it('skipping work logs it as partial and starts the break', () => {
    const { state, recorded } = skipPhase(pomodoro(), t0 + 20 * MIN);
    expect(recorded[0]).toMatchObject({ seconds: 20 * 60, completed: false });
    expect(state.phase).toBe('short_break');
  });
});
