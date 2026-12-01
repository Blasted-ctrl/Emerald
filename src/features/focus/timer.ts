import type { FocusDefaults, ID } from '@/types/models';

/**
 * Focus timer state machine. Pure and timestamp-based: elapsed time is always
 * derived from wall-clock timestamps, never from counting interval ticks, so
 * the timer stays correct when the app is backgrounded, the screen is locked
 * or the process is killed and restored from storage.
 */
export type FocusMode = 'pomodoro' | 'stopwatch';
export type FocusPhase = 'work' | 'short_break' | 'long_break';

export type FocusState = {
  id: ID;
  mode: FocusMode;
  courseId: ID | null;
  goal: string;
  phase: FocusPhase;
  /** Completed work phases in this session. */
  cycle: number;
  /** When the current running stretch started (ignored while paused). */
  segmentStartedAt: number;
  /** Elapsed ms in the current phase before the current running stretch. */
  accumulatedMs: number;
  pausedAt: number | null;
  /** Phase length; null means open-ended (stopwatch). */
  phaseDurationMs: number | null;
  /** When the current work phase first started (for the study log). */
  workStartedAt: number;
  config: FocusDefaults;
};

export type RecordedWork = {
  courseId: ID | null;
  goal: string;
  mode: FocusMode;
  startedAt: number;
  endedAt: number;
  seconds: number;
  completed: boolean;
};

/** Below this, a stopped work phase is not worth logging. */
export const MIN_RECORD_SECONDS = 60;

const MIN = 60_000;

export function phaseLengthMs(phase: FocusPhase, config: FocusDefaults): number {
  if (phase === 'work') return config.workMinutes * MIN;
  if (phase === 'short_break') return config.breakMinutes * MIN;
  return config.longBreakMinutes * MIN;
}

export function startFocus(args: {
  id: ID;
  mode: FocusMode;
  courseId: ID | null;
  goal: string;
  config: FocusDefaults;
  now: number;
}): FocusState {
  return {
    id: args.id,
    mode: args.mode,
    courseId: args.courseId,
    goal: args.goal.trim(),
    phase: 'work',
    cycle: 0,
    segmentStartedAt: args.now,
    accumulatedMs: 0,
    pausedAt: null,
    phaseDurationMs: args.mode === 'pomodoro' ? phaseLengthMs('work', args.config) : null,
    workStartedAt: args.now,
    config: args.config,
  };
}

export function elapsedMs(s: FocusState, now: number): number {
  return s.accumulatedMs + (s.pausedAt != null ? 0 : Math.max(0, now - s.segmentStartedAt));
}

export function remainingMs(s: FocusState, now: number): number | null {
  if (s.phaseDurationMs == null) return null;
  return Math.max(0, s.phaseDurationMs - elapsedMs(s, now));
}

/** Wall-clock instant the running phase will end, or null if paused/open-ended. */
export function phaseEndsAt(s: FocusState): number | null {
  if (s.phaseDurationMs == null || s.pausedAt != null) return null;
  return s.segmentStartedAt + (s.phaseDurationMs - s.accumulatedMs);
}

export function pause(s: FocusState, now: number): FocusState {
  if (s.pausedAt != null) return s;
  return { ...s, accumulatedMs: elapsedMs(s, now), pausedAt: now };
}

export function resume(s: FocusState, now: number): FocusState {
  if (s.pausedAt == null) return s;
  const startingFreshWork = s.phase === 'work' && s.accumulatedMs === 0;
  return {
    ...s,
    pausedAt: null,
    segmentStartedAt: now,
    workStartedAt: startingFreshWork ? now : s.workStartedAt,
  };
}

function nextBreak(s: FocusState, cycle: number): FocusPhase {
  return cycle % s.config.cyclesBeforeLongBreak === 0 ? 'long_break' : 'short_break';
}

/**
 * Advances through every phase boundary that has passed by `now`.
 * Returns the new state and any work phases that completed (to be logged).
 * After a break ends, the next work phase waits, paused, for the user.
 */
export function advance(s: FocusState, now: number): { state: FocusState; recorded: RecordedWork[] } {
  const recorded: RecordedWork[] = [];
  let state = s;
  // Bounded loop: at most a work + break transition per call is realistic,
  // the guard protects against malformed persisted state.
  for (let guard = 0; guard < 8; guard++) {
    if (state.mode !== 'pomodoro' || state.phaseDurationMs == null || state.pausedAt != null) break;
    const endAt = phaseEndsAt(state)!;
    if (now < endAt) break;

    if (state.phase === 'work') {
      const cycle = state.cycle + 1;
      recorded.push({
        courseId: state.courseId,
        goal: state.goal,
        mode: state.mode,
        startedAt: state.workStartedAt,
        endedAt: endAt,
        seconds: Math.round(state.phaseDurationMs / 1000),
        completed: true,
      });
      const phase = nextBreak(state, cycle);
      state = {
        ...state,
        phase,
        cycle,
        accumulatedMs: 0,
        segmentStartedAt: endAt,
        phaseDurationMs: phaseLengthMs(phase, state.config),
      };
    } else {
      state = {
        ...state,
        phase: 'work',
        accumulatedMs: 0,
        segmentStartedAt: endAt,
        pausedAt: endAt,
        workStartedAt: endAt,
        phaseDurationMs: phaseLengthMs('work', state.config),
      };
    }
  }
  return { state, recorded };
}

/** Skips the current phase (work counts as a partial session if long enough). */
export function skipPhase(s: FocusState, now: number): { state: FocusState; recorded: RecordedWork[] } {
  if (s.mode !== 'pomodoro') return { state: s, recorded: [] };
  const recorded: RecordedWork[] = [];
  if (s.phase === 'work') {
    const partial = workToRecord(s, now, false);
    if (partial) recorded.push(partial);
    const cycle = s.cycle + 1;
    const phase = nextBreak(s, cycle);
    return {
      state: {
        ...s,
        phase,
        cycle,
        accumulatedMs: 0,
        segmentStartedAt: now,
        pausedAt: null,
        phaseDurationMs: phaseLengthMs(phase, s.config),
      },
      recorded,
    };
  }
  return {
    state: {
      ...s,
      phase: 'work',
      accumulatedMs: 0,
      segmentStartedAt: now,
      pausedAt: null,
      workStartedAt: now,
      phaseDurationMs: phaseLengthMs('work', s.config),
    },
    recorded,
  };
}

function workToRecord(s: FocusState, now: number, completed: boolean): RecordedWork | null {
  if (s.phase !== 'work') return null;
  const seconds = Math.round(elapsedMs(s, now) / 1000);
  if (seconds < MIN_RECORD_SECONDS) return null;
  return {
    courseId: s.courseId,
    goal: s.goal,
    mode: s.mode,
    startedAt: s.workStartedAt,
    endedAt: s.pausedAt ?? now,
    seconds,
    completed,
  };
}

/** Ends the session. Work in progress is logged if it lasted at least a minute. */
export function stop(s: FocusState, now: number): RecordedWork | null {
  return workToRecord(s, now, s.mode === 'stopwatch');
}
