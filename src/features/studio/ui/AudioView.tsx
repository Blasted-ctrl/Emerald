import { Bookmark, BookmarkCheck, MessageCircleQuestion, Pause, Play, SkipBack, SkipForward } from 'lucide-react-native';
import { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';

import { Button, IconButton, PressableScale, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { studioRepo } from '@/database/repositories/studio';
import { useQuery } from '@/hooks/useQuery';
import { useAiConfigured } from '@/services/ai/connection';
import { isAbort } from '@/services/ai/client';
import { showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconStroke, radius, space } from '@/theme/tokens';

import { askAboutSegment } from '../audio/ask';
import { buildTimeline, formatClock, utteranceAt, type AudioContent } from '../audio/script';
import { RATES, useSpeechPlayer } from '../audio/useSpeechPlayer';
import type { StudioSource } from '../cache';
import { AUDIO_STYLE_OPTIONS } from '../settings';
import { Block, Chip, Cites, Rich } from './parts';
import { useArtifactState } from './useArtifactState';

type AudioState = { index: number; rate: number; bookmarks: string[]; checkpoints: boolean };

function parseAudioState(raw: unknown): AudioState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<AudioState>;
  return {
    index: typeof r.index === 'number' && r.index >= 0 ? Math.floor(r.index) : 0,
    rate: typeof r.rate === 'number' && (RATES as readonly number[]).includes(r.rate) ? r.rate : 1,
    bookmarks: Array.isArray(r.bookmarks) ? r.bookmarks.filter((b): b is string => typeof b === 'string').slice(0, 100) : [],
    checkpoints: r.checkpoints !== false,
  };
}

const segKey = (c: number, s: number) => `${c}:${s}`;

export function AudioView({
  artifactId,
  data,
  stored,
  sources,
  courseName,
}: {
  artifactId: string;
  data: AudioContent;
  stored: unknown;
  sources: readonly StudioSource[];
  courseName: string | null;
}) {
  const { colors } = useTheme();
  const configured = useAiConfigured();
  const [saved, setSaved] = useArtifactState<AudioState>(artifactId, () => parseAudioState(stored));
  const timeline = useMemo(() => buildTimeline(data, saved.rate), [data, saved.rate]);
  const player = useSpeechPlayer({
    content: data,
    timeline,
    initialIndex: saved.index,
    rate: saved.rate,
    checkpoints: saved.checkpoints,
    onPosition: (index) => setSaved((s) => (s.index === index ? s : { ...s, index })),
  });
  const { state } = player;
  const current = timeline.utterances[state.index];
  const chapterIndex = current?.chapter ?? 0;
  const segmentIndex = current?.segment ?? 0;
  const chapter = data.chapters[chapterIndex];
  const elapsed = current?.start ?? 0;
  const key = segKey(chapterIndex, segmentIndex);
  const bookmarked = saved.bookmarks.includes(key);

  const { data: questions } = useQuery(() => studioRepo.listQuestions(db(), artifactId), ['studio'], [artifactId]);

  // Asking about the current part.
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);

  const segmentStart = (c: number, s: number) => timeline.segmentStart.get(segKey(c, s)) ?? 0;
  const jumpSegment = (delta: number) => {
    const flat = data.chapters.flatMap((ch, ci) => ch.segments.map((_, si) => [ci, si] as const));
    const at = flat.findIndex(([c, s]) => c === chapterIndex && s === segmentIndex);
    const target = flat[Math.max(0, Math.min(flat.length - 1, at + delta))];
    // Back within a segment that has started goes to its start first.
    if (delta < 0 && state.index !== segmentStart(chapterIndex, segmentIndex)) return player.seek(segmentStart(chapterIndex, segmentIndex));
    if (target) player.seek(segmentStart(target[0], target[1]));
  };

  const [barWidth, setBarWidth] = useState(1);
  const onBar = (e: GestureResponderEvent) => {
    const ratio = Math.max(0, Math.min(1, e.nativeEvent.locationX / barWidth));
    player.seek(utteranceAt(timeline, ratio * timeline.total));
  };

  const openAsk = () => {
    player.pause();
    setAsking(true);
    setAnswer(null);
    setQuestion('');
  };

  const send = async () => {
    const q = question.trim();
    if (!q || busy) return;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setAnswer('');
    try {
      await askAboutSegment({
        artifactId,
        content: data,
        sources,
        chapter: chapterIndex,
        segment: segmentIndex,
        question: q,
        courseName,
        signal: abort.signal,
        onDelta: setAnswer,
        onProgress: setProgress,
      });
      setQuestion('');
    } catch (e) {
      if (!isAbort(e)) showError(e, 'The tutor could not answer');
    } finally {
      controller.current = null;
      setBusy(false);
      setProgress(null);
    }
  };

  const resume = () => {
    controller.current?.abort();
    setAsking(false);
    setAnswer(null);
    player.play();
  };

  const styleLabel = AUDIO_STYLE_OPTIONS.find((o) => o.value === data.style)?.label ?? 'Lesson';
  const pct = timeline.total ? Math.min(1, elapsed / timeline.total) : 0;

  return (
    <View style={styles.stack}>
      <Block title={chapter ? `${chapterIndex + 1}. ${chapter.title}` : data.title} detail={`${styleLabel} · ${data.chapters.length} chapters · read by your device's voice`}>
        <PressableScale static accessibilityRole="adjustable" accessibilityLabel="Position in the lesson" onPress={onBar} onLayout={(e: LayoutChangeEvent) => setBarWidth(Math.max(1, e.nativeEvent.layout.width))} style={styles.barHit}>
          <View style={[styles.bar, { backgroundColor: colors.raised }]}>
            <View style={[styles.barFill, { width: `${pct * 100}%`, backgroundColor: colors.accent }]} />
            {timeline.chapters.slice(1).map((c) => (
              <View key={c.index} style={[styles.tick, { left: `${(c.start / Math.max(1, timeline.total)) * 100}%`, backgroundColor: colors.background }]} />
            ))}
          </View>
        </PressableScale>
        <View style={styles.timeRow}>
          <Text variant="mono" tone="muted" tabular>
            {formatClock(elapsed)}
          </Text>
          <Text variant="mono" tone="muted" tabular>
            about {formatClock(timeline.total)}
          </Text>
        </View>
        <View style={styles.controls}>
          <IconButton icon={SkipBack} label="Previous part" onPress={() => jumpSegment(-1)} />
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={state.playing ? 'Pause' : 'Play'}
            onPress={state.playing ? player.pause : player.play}
            style={[styles.playButton, { backgroundColor: colors.primary }]}
          >
            {state.playing ? <Pause size={22} color={colors.onPrimary} strokeWidth={iconStroke} /> : <Play size={22} color={colors.onPrimary} strokeWidth={iconStroke} />}
          </PressableScale>
          <IconButton icon={SkipForward} label="Next part" onPress={() => jumpSegment(1)} />
          <View style={{ flex: 1 }} />
          <IconButton
            icon={bookmarked ? BookmarkCheck : Bookmark}
            label={bookmarked ? 'Remove bookmark' : 'Bookmark this part'}
            selected={bookmarked}
            tone={bookmarked ? 'accent' : 'default'}
            onPress={() => setSaved((s) => ({ ...s, bookmarks: bookmarked ? s.bookmarks.filter((b) => b !== key) : [...s.bookmarks, key] }))}
          />
          <Button label="Ask" icon={MessageCircleQuestion} size="sm" onPress={openAsk} />
        </View>
        <View style={styles.wrap}>
          {RATES.map((r) => (
            <Chip key={r} label={`${r}×`} selected={saved.rate === r} onPress={() => setSaved((s) => ({ ...s, rate: r }))} />
          ))}
          {data.chapters.some((c) => c.segments.some((s) => s.checkpoint)) ? (
            <Chip label="Pause at checkpoints" selected={saved.checkpoints} onPress={() => setSaved((s) => ({ ...s, checkpoints: !s.checkpoints }))} />
          ) : null}
        </View>
        {state.finished && !state.checkpoint ? (
          <Text variant="small" tone="secondary">
            End of the lesson. Press play to start again.
          </Text>
        ) : null}
        {state.error ? (
          <Text variant="small" tone="danger">
            {state.error} Text-to-speech needs a voice installed on the device (Android settings, Text-to-speech output).
          </Text>
        ) : null}
      </Block>

      {state.checkpoint ? (
        <Block title="Checkpoint" detail="Think it through, then continue.">
          <Rich text={state.checkpoint} />
          <View style={styles.wrap}>
            <Button label="Continue" icon={Play} variant="primary" size="sm" onPress={player.play} />
            <Button label="Ask about it" icon={MessageCircleQuestion} size="sm" onPress={openAsk} />
          </View>
        </Block>
      ) : null}

      {asking ? (
        <Block title="Ask about this part" detail={`${chapter?.title ?? ''} · the tutor sees the transcript here${sources.length ? ' and the lesson’s sources' : ''}`}>
          {!configured ? (
            <Text variant="small" tone="secondary">
              Asking needs your Emerald AI server. Connect it in Settings; the lesson keeps playing without it.
            </Text>
          ) : (
            <>
              <TextField label="Your question" value={question} onChangeText={setQuestion} multiline editable={!busy} placeholder="What did that step mean?" style={{ minHeight: 56 }} />
              {progress ? (
                <View style={styles.wrap}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text variant="small" tone="secondary">
                    {progress}
                  </Text>
                </View>
              ) : null}
              {answer ? <Rich text={answer} /> : busy ? <ActivityIndicator size="small" color={colors.primary} /> : null}
            </>
          )}
          <View style={styles.wrap}>
            {configured ? <Button label="Ask" variant="primary" size="sm" loading={busy} disabled={!question.trim()} onPress={send} /> : null}
            <Button label="Resume lesson" icon={Play} size="sm" onPress={resume} />
          </View>
        </Block>
      ) : null}

      <Block title="Chapters">
        {timeline.chapters.map((c) => (
          <PressableScale key={c.index} static accessibilityRole="button" onPress={() => player.seek(c.firstUtterance)} style={styles.chapterRow}>
            <Text variant="mono" tone="muted" tabular style={{ width: 52 }}>
              {formatClock(c.start)}
            </Text>
            <View style={{ flex: 1 }}>
              <Text variant="label" tone={c.index === chapterIndex ? 'accent' : 'primary'}>
                {c.index + 1}. {c.title}
              </Text>
              {data.chapters[c.index]?.summary ? (
                <Text variant="caption" tone="muted" numberOfLines={2}>
                  {data.chapters[c.index]!.summary}
                </Text>
              ) : null}
            </View>
          </PressableScale>
        ))}
      </Block>

      {saved.bookmarks.length ? (
        <Block title="Bookmarks">
          {saved.bookmarks.map((b) => {
            const [c, s] = b.split(':').map(Number) as [number, number];
            const seg = data.chapters[c]?.segments[s];
            if (!seg) return null;
            const at = timeline.utterances[segmentStart(c, s)]?.start ?? 0;
            return (
              <PressableScale key={b} static accessibilityRole="button" onPress={() => player.seek(segmentStart(c, s))} style={styles.chapterRow}>
                <Text variant="mono" tone="muted" tabular style={{ width: 52 }}>
                  {formatClock(at)}
                </Text>
                <Text variant="small" numberOfLines={2} style={{ flex: 1 }}>
                  {seg.say}
                </Text>
              </PressableScale>
            );
          })}
        </Block>
      ) : null}

      <Block title="Transcript" detail="Tap a line to play from there.">
        {data.chapters.map((c, ci) => (
          <View key={ci} style={{ gap: space[2] }}>
            <Text variant="label" tone="secondary" accessibilityRole="header">
              {ci + 1}. {c.title}
            </Text>
            {c.segments.map((s, si) => {
              const active = ci === chapterIndex && si === segmentIndex;
              const asked = (questions ?? []).filter((q) => q.chapter === ci && q.segment === si);
              return (
                <View key={si} style={{ gap: space[1] }}>
                  <PressableScale
                    static
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => player.seek(segmentStart(ci, si))}
                    style={[styles.segment, active && { backgroundColor: colors.accentSoft }]}
                  >
                    {data.speakers.length > 1 ? (
                      <Text variant="caption" tone="muted">
                        {data.speakers.find((sp) => sp.id === s.speaker)?.name}
                      </Text>
                    ) : null}
                    <Rich text={s.show || s.say} />
                    <Cites list={s.citations} />
                  </PressableScale>
                  {asked.map((q) => (
                    <View key={q.id} style={[styles.asked, { borderLeftColor: colors.hairlineStrong }]}>
                      <Text variant="caption" tone="muted">
                        You asked: {q.question}
                      </Text>
                      {q.status === 'error' ? (
                        <Text variant="small" tone="danger">
                          {q.answer || 'No answer.'}
                        </Text>
                      ) : q.answer ? (
                        <Rich size="sm" text={q.answer} />
                      ) : null}
                    </View>
                  ))}
                </View>
              );
            })}
          </View>
        ))}
      </Block>
      <Text variant="caption" tone="muted">
        Times are estimates from the length of the text. Playback uses the voices installed on this device, works offline when a voice is installed, and stops when you leave this screen.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space[4] },
  barHit: { paddingVertical: space[2] },
  bar: { height: 6, borderRadius: 3, overflow: 'hidden' },
  barFill: { height: 6 },
  tick: { position: 'absolute', top: 0, width: 2, height: 6 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between' },
  controls: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  playButton: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], alignItems: 'center' },
  chapterRow: { flexDirection: 'row', gap: space[3], alignItems: 'flex-start', minHeight: 40, paddingVertical: space[1] },
  segment: { borderRadius: radius.md, padding: space[2], gap: 2 },
  asked: { borderLeftWidth: 2, marginLeft: space[2], paddingLeft: space[3], gap: 2 },
});
