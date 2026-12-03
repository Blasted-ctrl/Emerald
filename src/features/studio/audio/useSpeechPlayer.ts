import * as Speech from 'expo-speech';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { AudioContent, SpeakerId, Timeline } from './script';

/**
 * Plays a script with the device's own text-to-speech (expo-speech), one
 * utterance (a few sentences) at a time. Android cannot pause speech in the
 * middle, so pause stops the current utterance and resume starts it again
 * from its beginning; utterances are short, so little is repeated.
 *
 * Only voices installed on the device are used; nothing imitates a real
 * person's voice. The two speakers of a discussion get two different device
 * voices when the device has them, otherwise two pitches of one voice.
 */

export const RATES = [0.75, 1, 1.25, 1.5, 1.75] as const;

export type PlayerState = {
  index: number;
  playing: boolean;
  /** A checkpoint question is waiting before the next segment. */
  checkpoint: string | null;
  finished: boolean;
  error: string | null;
};

type VoicePick = Record<SpeakerId, { voice?: string; pitch: number }>;

function pickVoices(voices: Speech.Voice[], twoSpeakers: boolean): VoicePick {
  const english = voices.filter((v) => /^en([-_]|$)/i.test(v.language));
  const pool = english.length ? english : voices;
  const enhanced = pool.filter((v) => v.quality === Speech.VoiceQuality.Enhanced);
  const ordered = [...enhanced, ...pool.filter((v) => !enhanced.includes(v))];
  const a = ordered[0];
  const b = ordered.find((v) => v.identifier !== a?.identifier && v.language === a?.language) ?? ordered.find((v) => v.identifier !== a?.identifier);
  if (!twoSpeakers) return { a: { voice: a?.identifier, pitch: 1 }, b: { voice: a?.identifier, pitch: 1 } };
  return b ? { a: { voice: a?.identifier, pitch: 1 }, b: { voice: b.identifier, pitch: 1.05 } } : { a: { voice: a?.identifier, pitch: 0.95 }, b: { voice: a?.identifier, pitch: 1.2 } };
}

export function useSpeechPlayer(opts: {
  content: AudioContent;
  timeline: Timeline;
  initialIndex: number;
  rate: number;
  checkpoints: boolean;
  onPosition?: (index: number) => void;
}) {
  const { timeline, rate, checkpoints, onPosition } = opts;
  const [state, setState] = useState<PlayerState>({ index: Math.min(opts.initialIndex, Math.max(0, timeline.utterances.length - 1)), playing: false, checkpoint: null, finished: false, error: null });
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });
  const token = useRef(0);
  const voices = useRef<VoicePick>({ a: { pitch: 1 }, b: { pitch: 1.2 } });
  const twoSpeakers = opts.content.speakers.length > 1;
  // Latest values for callbacks fired by the speech engine.
  const live = useRef({ timeline, rate, checkpoints, content: opts.content, onPosition });
  useEffect(() => {
    live.current = { timeline, rate, checkpoints, content: opts.content, onPosition };
  });

  useEffect(() => {
    let cancelled = false;
    Speech.getAvailableVoicesAsync()
      .then((list) => {
        if (!cancelled) voices.current = pickVoices(list, twoSpeakers);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [twoSpeakers]);

  // Stop speaking when the player goes away.
  useEffect(
    () => () => {
      token.current++;
      Speech.stop().catch(() => undefined);
    },
    [],
  );

  // The engine calls back after each utterance; the next one is started through this ref.
  const speakNext = useRef<(index: number) => void>(() => undefined);
  const speakFrom = useCallback((index: number) => {
    const { timeline: tl, rate: r } = live.current;
    const u = tl.utterances[index];
    const my = ++token.current;
    if (!u) {
      setState((s) => ({ ...s, playing: false, finished: true }));
      return;
    }
    setState((s) => ({ ...s, index, playing: true, checkpoint: null, finished: false, error: null }));
    live.current.onPosition?.(index);
    const v = voices.current[u.speaker];
    Speech.speak(u.text, {
      rate: r,
      pitch: v.pitch,
      ...(v.voice ? { voice: v.voice } : {}),
      onDone: () => {
        if (my !== token.current) return;
        const { timeline: t, checkpoints: cp, content } = live.current;
        const next = t.utterances[index + 1];
        // A checkpoint waits at the end of its segment.
        const segmentEnds = !next || next.segment !== u.segment || next.chapter !== u.chapter;
        const question = segmentEnds && cp ? content.chapters[u.chapter]?.segments[u.segment]?.checkpoint : null;
        if (question) {
          token.current++;
          setState((s) => ({ ...s, index: Math.min(index + 1, t.utterances.length - 1), playing: false, checkpoint: question, finished: !next }));
          live.current.onPosition?.(Math.min(index + 1, t.utterances.length - 1));
          return;
        }
        if (!next) {
          setState((s) => ({ ...s, playing: false, finished: true }));
          return;
        }
        speakNext.current(index + 1);
      },
      onError: (e: Error) => {
        if (my !== token.current) return;
        setState((s) => ({ ...s, playing: false, error: e?.message || 'The device could not speak this part.' }));
      },
    });
  }, []);

  useEffect(() => {
    speakNext.current = speakFrom;
  }, [speakFrom]);

  const stopSpeech = useCallback((): Promise<void> => {
    token.current++;
    return Speech.stop().catch(() => undefined);
  }, []);

  const play = useCallback(() => {
    const s = stateRef.current;
    if (s.playing) return;
    if (s.checkpoint && s.finished) {
      // The last checkpoint of the lesson: nothing left to play.
      setState((st) => ({ ...st, checkpoint: null }));
      return;
    }
    speakFrom(s.finished ? 0 : s.index);
  }, [speakFrom]);

  const pause = useCallback(() => {
    void stopSpeech();
    setState((s) => ({ ...s, playing: false }));
  }, [stopSpeech]);

  const seek = useCallback(
    (index: number, autoplay?: boolean) => {
      const clamped = Math.max(0, Math.min(index, live.current.timeline.utterances.length - 1));
      const resume = autoplay ?? stateRef.current.playing;
      const stopped = stopSpeech();
      setState((s) => ({ ...s, index: clamped, playing: resume, checkpoint: null, finished: false }));
      live.current.onPosition?.(clamped);
      if (resume) void stopped.then(() => speakFrom(clamped));
    },
    [speakFrom, stopSpeech],
  );

  // A new rate takes effect from the start of the current utterance.
  const lastRate = useRef(rate);
  useEffect(() => {
    if (lastRate.current === rate) return;
    lastRate.current = rate;
    const s = stateRef.current;
    if (s.playing) void stopSpeech().then(() => speakFrom(s.index));
  }, [rate, speakFrom, stopSpeech]);

  return { state, play, pause, seek, dismissCheckpoint: () => setState((s) => ({ ...s, checkpoint: null })) };
}
