import { useRouter } from 'expo-router';
import { ArrowLeft, ArrowRight, BookOpenCheck, Check, Pencil, RotateCcw } from 'lucide-react-native';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, EmptyState, IconButton, PressableScale, Screen, Text } from '@/components/ui';
import { db } from '@/database/client';
import { lessonsRepo, type Lesson } from '@/database/repositories/lessons';
import { useQuery } from '@/hooks/useQuery';
import { mutate, type Table } from '@/stores/dataStore';
import { confirm, showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { BlockView } from './BlockView';
import { canAdvance, completion, evidenceKindForBlock, isComplete, pruneState, resumeIndex, type BlockState, type LessonState, type Progress } from './progress';
import { BLOCK_LABELS, type LessonContent } from './schema';

async function load(id: string) {
  const [lesson, progress] = await Promise.all([lessonsRepo.get(db(), id), lessonsRepo.getProgress(db(), id)]);
  return { lesson, progress };
}

/** Plays a lesson one block at a time, saving after every step, and resumes where it was left. */
export function LessonPlayerScreen({ lessonId }: { lessonId: string }) {
  const router = useRouter();
  // The player owns the progress while it is open; a refetch only matters when the
  // lesson itself was edited, which remounts the player (its key has updatedAt).
  const q = useQuery(() => load(lessonId), ['lessons'], [lessonId]);
  if (q.loading) return <Screen title="Lesson" back>{null}</Screen>;
  const lesson = q.data?.lesson;
  if (!lesson) {
    return (
      <Screen title="Lesson" back>
        <EmptyState icon={BookOpenCheck} title="Lesson not found" body={q.error ? q.error.message : 'It may have been deleted.'} />
      </Screen>
    );
  }
  if (!lesson.content) {
    return (
      <Screen title={lesson.title} back>
        <EmptyState
          icon={BookOpenCheck}
          title="This lesson cannot be played"
          body={`It failed validation: ${lesson.errors.slice(0, 3).join('; ')}`}
          action={<Button label="Open in the editor" icon={Pencil} onPress={() => router.push({ pathname: '/lessons/edit', params: { id: lesson.id } })} />}
        />
      </Screen>
    );
  }
  return <Player key={`${lesson.id}:${lesson.updatedAt}`} lesson={lesson} content={lesson.content} initial={q.data?.progress ?? null} />;
}

function Player({ lesson, content, initial }: { lesson: Lesson; content: LessonContent; initial: Progress | null }) {
  const router = useRouter();
  const { colors } = useTheme();
  const blocks = content.blocks;
  const [state, setState] = useState<LessonState>(() => pruneState(blocks, initial?.state ?? {}));
  const [index, setIndex] = useState(() => resumeIndex(blocks, initial ? { currentIndex: initial.currentIndex, state: pruneState(blocks, initial.state) } : null));
  const [finished, setFinished] = useState(() => !!initial?.completedAt && completion(blocks, initial.state).done === blocks.length);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  /** Saves in order; a failed save is reported and the next one still runs. */
  const persist = useCallback(
    (nextIndex: number, nextState: LessonState, evidence?: { blockId: string; outcome: number }) => {
      const block = evidence ? blocks.find((b) => b.id === evidence.blockId) : undefined;
      const kind = block ? evidenceKindForBlock(block) : null;
      const done = completion(blocks, nextState).done === blocks.length;
      const tables: Table[] = evidence && kind && lesson.conceptId ? ['lessons', 'knowledge'] : ['lessons'];
      queue.current = queue.current
        .then(() =>
          mutate(tables, () =>
            lessonsRepo.saveProgress(
              db(),
              lesson.id,
              { currentIndex: nextIndex, state: nextState, completed: done },
              evidence && kind ? { blockId: evidence.blockId, outcome: evidence.outcome, kind } : null,
            ),
          ),
        )
        .catch((e: unknown) => showError(e, 'Your progress could not be saved'));
    },
    [blocks, lesson.id, lesson.conceptId],
  );

  const block = blocks[index]!;
  const blockState: BlockState = state[block.id] ?? {};
  const { done, total } = completion(blocks, state);

  const change = (next: BlockState, outcome?: number) => {
    const nextState = { ...state, [block.id]: next };
    setState(nextState);
    persist(index, nextState, outcome == null ? undefined : { blockId: block.id, outcome });
  };

  /** Moving on counts reading an explanation, a worked example or a Lab visit as done. */
  const markRead = (s: LessonState): LessonState => {
    const cur = s[block.id] ?? {};
    if (block.type === 'explanation' || block.type === 'lab' || block.type === 'reflection') return cur.done ? s : { ...s, [block.id]: { ...cur, done: true } };
    if (block.type === 'worked_example') return (cur.revealed ?? 0) >= block.steps.length ? s : { ...s, [block.id]: { ...cur, revealed: block.steps.length } };
    return s;
  };

  const go = (to: number) => {
    const target = Math.max(0, Math.min(blocks.length - 1, to));
    setIndex(target);
    persist(target, state);
  };

  const next = () => {
    const nextState = markRead(state);
    setState(nextState);
    if (index >= blocks.length - 1) {
      setFinished(true);
      persist(index, nextState);
      return;
    }
    setIndex(index + 1);
    persist(index + 1, nextState);
  };

  const restart = async () => {
    const ok = await confirm({
      title: 'Start this lesson again?',
      message: 'Your answers so far are cleared from the lesson. Anything already recorded as learning evidence stays.',
      confirmLabel: 'Start again',
    });
    if (!ok) return;
    try {
      await queue.current;
      await mutate(['lessons'], () => lessonsRepo.restart(db(), lesson.id));
      setState({});
      setIndex(0);
      setFinished(false);
    } catch (e) {
      showError(e);
    }
  };

  const actions = (
    <>
      <IconButton icon={RotateCcw} label="Start again" onPress={restart} />
      <IconButton icon={Pencil} label="Edit lesson" onPress={() => router.push({ pathname: '/lessons/edit', params: { id: lesson.id } })} />
    </>
  );
  const subtitle = [lesson.conceptName ? `Concept: ${lesson.conceptName}` : null, lesson.courseName].filter(Boolean).join(' · ') || undefined;

  if (finished) {
    return (
      <Screen back title={lesson.title} subtitle={subtitle} actions={actions}>
        <Summary content={content} state={state} conceptName={lesson.conceptName} onReview={() => { setFinished(false); go(0); }} onRestart={restart} />
      </Screen>
    );
  }

  const allowed = canAdvance(block, blockState);
  return (
    <Screen back title={lesson.title} eyebrow={`Block ${index + 1} of ${blocks.length}  ·  ${BLOCK_LABELS[block.type]}`} subtitle={subtitle} actions={actions}>
      <View style={styles.page}>
        <View style={styles.track} accessibilityLabel={`${done} of ${total} blocks done`}>
          {blocks.map((b, i) => {
            const complete = isComplete(b, state[b.id]);
            return (
              <PressableScale
                key={b.id}
                static
                accessibilityRole="button"
                accessibilityLabel={`Go to block ${i + 1}, ${BLOCK_LABELS[b.type]}${complete ? ', done' : ''}`}
                accessibilityState={{ selected: i === index }}
                hitSlop={6}
                onPress={() => go(i)}
                style={[
                  styles.dot,
                  {
                    backgroundColor: complete ? colors.primary : colors.raised,
                    borderColor: i === index ? colors.accent : complete ? colors.primary : colors.hairlineStrong,
                  },
                ]}
              />
            );
          })}
        </View>

        <Card style={styles.card}>
          <BlockView key={block.id} block={block} state={blockState} onChange={change} />
        </Card>

        <View style={styles.nav}>
          <Button label="Back" icon={ArrowLeft} variant="ghost" disabled={index === 0} onPress={() => go(index - 1)} />
          <View style={{ flex: 1 }} />
          {!allowed ? (
            <Text variant="caption" tone="muted" style={{ flexShrink: 1 }}>
              {block.type === 'prediction' ? 'Commit to a prediction to go on' : 'Answer to go on'}
            </Text>
          ) : null}
          <Button
            label={index === blocks.length - 1 ? 'Finish' : 'Continue'}
            icon={index === blocks.length - 1 ? Check : ArrowRight}
            variant="primary"
            disabled={!allowed}
            onPress={next}
          />
        </View>
      </View>
    </Screen>
  );
}

function Summary({ content, state, conceptName, onReview, onRestart }: { content: LessonContent; state: LessonState; conceptName: string | null; onReview: () => void; onRestart: () => void }) {
  const checks = content.blocks.filter((b) => b.type === 'check');
  const firstRight = checks.filter((b) => state[b.id]?.correct === true).length;
  const predictions = content.blocks.filter((b) => b.type === 'prediction' && b.options.length && b.correctIndex != null);
  const predictedRight = predictions.filter((b) => b.type === 'prediction' && state[b.id]?.choice === b.correctIndex).length;
  const recalls = content.blocks.filter((b) => b.type === 'recall');
  const recalled = recalls.filter((b) => state[b.id]?.rating === 'got').length;
  const lines = [
    checks.length ? `${firstRight} of ${checks.length} check question${checks.length === 1 ? '' : 's'} right first time` : null,
    predictions.length ? `${predictedRight} of ${predictions.length} prediction${predictions.length === 1 ? '' : 's'} right` : null,
    recalls.length ? `${recalled} of ${recalls.length} recalled fully` : null,
  ].filter((l): l is string => !!l);
  return (
    <Card style={[styles.card, { gap: space[4] }]}>
      <Text variant="heading">Lesson complete</Text>
      {lines.map((l) => (
        <Text key={l} variant="body">
          {l}
        </Text>
      ))}
      <Text variant="small" tone="secondary">
        {conceptName
          ? `Your answers count as evidence for ${conceptName} in the knowledge map. Come back to the recall prompts in a few days: remembering after a gap is what lasts.`
          : 'Link this lesson to a concept in the editor and your answers will count as evidence in the knowledge map.'}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        <Button label="Look through it again" variant="secondary" onPress={onReview} />
        <Button label="Start again" icon={RotateCcw} variant="ghost" onPress={onRestart} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  page: { gap: space[4], maxWidth: 820, width: '100%' },
  track: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], alignItems: 'center' },
  dot: { width: 14, height: 14, borderRadius: radius.pill, borderWidth: 2 },
  card: { gap: space[3] },
  nav: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
});
