import { Pause, Play, RotateCcw, StepBack, StepForward } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { IconButton, SegmentedControl, Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

export const SPEEDS = [0.5, 1, 2, 4] as const;
export type Speed = (typeof SPEEDS)[number];

export type StepPlayer = {
  /** Current frame, always within [0, count - 1]. */
  index: number;
  count: number;
  playing: boolean;
  speed: Speed;
  setSpeed: (s: Speed) => void;
  toggle: () => void;
  stepForward: () => void;
  stepBack: () => void;
  reset: () => void;
  seek: (i: number) => void;
};

/**
 * Plays through `count` discrete frames. Frames change in whole steps (no
 * tweening), so playback is the same with reduced motion on.
 */
export function useStepPlayer(count: number, baseMs = 700): StepPlayer {
  const [raw, setRaw] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const last = Math.max(0, count - 1);
  const index = Math.min(raw, last);
  const active = playing && index < last;

  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setRaw((i) => i + 1), baseMs / speed);
    return () => clearInterval(id);
  }, [active, speed, baseMs]);

  return {
    index,
    count,
    playing: active,
    speed,
    setSpeed,
    toggle: () => {
      if (active) setPlaying(false);
      else {
        if (index >= last) setRaw(0);
        setPlaying(true);
      }
    },
    stepForward: () => {
      setPlaying(false);
      setRaw(Math.min(last, index + 1));
    },
    stepBack: () => {
      setPlaying(false);
      setRaw(Math.max(0, index - 1));
    },
    reset: () => {
      setPlaying(false);
      setRaw(0);
    },
    seek: (i) => setRaw(Math.max(0, Math.min(last, Math.round(i)))),
  };
}

export type TimePlayer = {
  /** Simulation time shown, in [0, duration]. */
  t: number;
  playing: boolean;
  speed: Speed;
  setSpeed: (s: Speed) => void;
  toggle: () => void;
  stepForward: () => void;
  stepBack: () => void;
  reset: () => void;
  /** True when reduced motion turns playback into discrete steps. */
  stepped: boolean;
};

const STEPS_PER_RUN = 40;

/**
 * Plays simulated time. Normally a requestAnimationFrame loop advances time
 * smoothly at `secondsPerSecond` x speed; with reduced motion it jumps in
 * 1/40ths of the run twice a second instead of animating.
 */
export function useTimePlayer(duration: number, secondsPerSecond = 1): TimePlayer {
  const reduced = useReducedMotion();
  const [raw, setRaw] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const t = Math.min(raw, duration);
  const active = playing && t < duration;
  const stepSize = duration / STEPS_PER_RUN;

  useEffect(() => {
    if (!active) return;
    if (reduced) {
      const id = setInterval(() => setRaw((x) => Math.min(duration, x + stepSize)), 500 / speed);
      return () => clearInterval(id);
    }
    let frame = 0;
    let prev: number | null = null;
    const tick = (now: number) => {
      if (prev != null) {
        const dt = Math.min(0.1, (now - prev) / 1000);
        setRaw((x) => Math.min(duration, x + dt * secondsPerSecond * speed));
      }
      prev = now;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active, reduced, speed, duration, stepSize, secondsPerSecond]);

  return {
    t,
    playing: active,
    speed,
    setSpeed,
    stepped: reduced,
    toggle: () => {
      if (active) setPlaying(false);
      else {
        if (t >= duration) setRaw(0);
        setPlaying(true);
      }
    },
    stepForward: () => {
      setPlaying(false);
      setRaw(Math.min(duration, t + stepSize));
    },
    stepBack: () => {
      setPlaying(false);
      setRaw(Math.max(0, t - stepSize));
    },
    reset: () => {
      setPlaying(false);
      setRaw(0);
    },
  };
}

/** Reset, step back, play or pause, step forward, speed, and a progress line. */
export function PlayerControls({
  player,
  position,
  progress,
  disabled,
}: {
  player: Pick<StepPlayer, 'playing' | 'speed' | 'setSpeed' | 'toggle' | 'stepForward' | 'stepBack' | 'reset'>;
  /** e.g. "Step 4 of 31" or "t = 2.40 s". */
  position: string;
  /** 0..1 */
  progress: number;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.root}>
      <View style={styles.row}>
        <IconButton icon={RotateCcw} label="Reset" disabled={disabled} onPress={player.reset} />
        <IconButton icon={StepBack} label="Step back" disabled={disabled} onPress={player.stepBack} />
        <IconButton
          icon={player.playing ? Pause : Play}
          label={player.playing ? 'Pause' : 'Play'}
          tone="accent"
          selected={player.playing}
          disabled={disabled}
          onPress={player.toggle}
        />
        <IconButton icon={StepForward} label="Step forward" disabled={disabled} onPress={player.stepForward} />
        <Text variant="mono" tone="secondary" tabular numberOfLines={1} style={styles.position}>
          {position}
        </Text>
      </View>
      <View style={[styles.bar, { backgroundColor: colors.hairline }]}>
        <View style={[styles.barFill, { width: `${Math.round(Math.max(0, Math.min(1, progress)) * 1000) / 10}%`, backgroundColor: colors.textMuted }]} />
      </View>
      <SegmentedControl
        accessibilityLabel="Playback speed"
        value={player.speed}
        onChange={player.setSpeed}
        options={SPEEDS.map((s) => ({ value: s, label: `${s}x` }))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: space[2] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  position: { flex: 1, textAlign: 'right' },
  bar: { height: 3, borderRadius: radius.xs, overflow: 'hidden' },
  barFill: { height: 3 },
});
