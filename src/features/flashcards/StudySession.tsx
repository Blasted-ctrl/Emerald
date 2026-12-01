import { useRouter } from 'expo-router';
import { Undo2, X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Divider, IconButton, PressableScale, Text } from '@/components/ui';
import { db } from '@/database/client';
import { flashcardsRepo, type Flashcard } from '@/database/repositories/flashcards';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import type { ID } from '@/types/models';

import { CardFace } from './CardFace';
import { RatingButtons } from './RatingButtons';
import { createQueue, MAX_ANSWER_MS, remaining, requeue, takeNext, undoInQueue, type SessionQueue, type SessionResult } from './session';
import { formatInterval, previewCard, reviewCard, type Grade } from './srs';
import { StudySummary } from './StudySummary';

type UndoEntry = { reviewId: ID; before: Flashcard };

type Session = {
  queue: SessionQueue;
  current: Flashcard | null;
  early: boolean;
  revealed: boolean;
  undo: UndoEntry[];
  results: SessionResult[];
};

const UNDO_DEPTH = 50;
const FADE_MS = 220;

function start(cards: Flashcard[], upcoming: Flashcard[], now: number): Session {
  const next = takeNext(createQueue(cards, upcoming), now);
  return {
    queue: next?.queue ?? { ready: [], waiting: [] },
    current: next?.card ?? null,
    early: next?.early ?? false,
    revealed: false,
    undo: [],
    results: [],
  };
}

/** Interval labels for the rating buttons, computed when the card is shown. */
function useIntervals(card: Flashcard | null): Record<Grade, string> | undefined {
  const { data } = useQuery(
    async () => {
      if (!card) return null;
      const now = Date.now();
      const due = await previewCard(card.id, card, now);
      const labels: Record<Grade, string> = {
        1: formatInterval(due[1] - now),
        2: formatInterval(due[2] - now),
        3: formatInterval(due[3] - now),
        4: formatInterval(due[4] - now),
      };
      return { key: `${card.id}:${card.reps}:${card.dueAt}`, labels };
    },
    [],
    [card?.id, card?.reps, card?.dueAt],
  );
  // Ignore a result that belongs to the previous card while the new one loads.
  return card && data?.key === `${card.id}:${card.reps}:${card.dueAt}` ? data.labels : undefined;
}

/**
 * One study session: shows a card, reveals the answer, records the rating
 * immediately and moves on. Learning cards come back during the session.
 */
export function StudySession({
  deckId,
  title,
  cards,
  upcoming,
  loadedAt,
  onStudyMore,
}: {
  deckId: string | null;
  title: string;
  cards: Flashcard[];
  upcoming: Flashcard[];
  loadedAt: number;
  onStudyMore: (extraNew: number) => void;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { gutter, isTablet } = useLayout();
  const reduceMotion = useReducedMotion();
  const [session, setSession] = useState<Session>(() => start(cards, upcoming, loadedAt));
  const [busy, setBusy] = useState(false);
  const shownAt = useRef(loadedAt);
  const intervals = useIntervals(session.current);

  const { current, revealed } = session;
  const left = remaining(session.queue, current);
  const leftTotal = left.fresh + left.learning + left.review;
  const answered = session.results.length;
  const progress = answered + leftTotal ? answered / (answered + leftTotal) : 1;

  const advance = (base: Session, now: number) => {
    const next = takeNext(base.queue, now);
    setSession({
      ...base,
      queue: next?.queue ?? base.queue,
      current: next?.card ?? null,
      early: next?.early ?? false,
      revealed: false,
    });
    shownAt.current = Date.now();
  };

  const reveal = () => {
    if (current && !revealed) setSession((s) => ({ ...s, revealed: true }));
  };

  const rate = async (grade: Grade) => {
    const card = session.current;
    if (!card || !session.revealed || busy) return;
    setBusy(true);
    const now = Date.now();
    const durationMs = Math.min(MAX_ANSWER_MS, Math.max(0, now - shownAt.current));
    try {
      const outcome = await reviewCard(card.id, card, grade, now);
      const reviewId = await mutate(['flashcards'], () => flashcardsRepo.recordReview(db(), card, grade, outcome, { now, durationMs }));
      advance(
        {
          ...session,
          queue: requeue(session.queue, { ...card, ...outcome.next }, now),
          undo: [...session.undo, { reviewId, before: card }].slice(-UNDO_DEPTH),
          results: [...session.results, { cardId: card.id, grade, stateBefore: card.state, durationMs }],
        },
        now,
      );
    } catch (e) {
      const stillThere = await flashcardsRepo.getCard(db(), card.id).catch(() => card);
      if (!stillThere) {
        showToast({ message: 'That card was deleted, so it was skipped' });
        advance(session, now);
      } else {
        showError(e, 'The rating could not be saved');
      }
    } finally {
      setBusy(false);
    }
  };

  const undo = async () => {
    const last = session.undo[session.undo.length - 1];
    if (!last || busy) return;
    setBusy(true);
    try {
      await mutate(['flashcards'], () => flashcardsRepo.undoReview(db(), last.reviewId));
      setSession({
        queue: undoInQueue(session.queue, last.before, session.current),
        current: last.before,
        early: false,
        revealed: false,
        undo: session.undo.slice(0, -1),
        results: session.results.slice(0, -1),
      });
      shownAt.current = Date.now();
    } catch (e) {
      showError(e, 'The rating could not be undone');
    } finally {
      setBusy(false);
    }
  };

  // Hardware keyboard (web preview): Space or Enter reveals, 1-4 rate, U undoes.
  const keyHandler = useRef<(key: string) => void>(() => undefined);
  useEffect(() => {
    keyHandler.current = (key) => {
      if (key === ' ' || key === 'Enter') reveal();
      else if (revealed && ['1', '2', '3', '4'].includes(key)) void rate(Number(key) as Grade);
      else if (key === 'u' || key === 'U') void undo();
    };
  });
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const target = globalThis as unknown as {
      addEventListener: (type: string, fn: (e: { key: string; preventDefault: () => void; target: unknown }) => void) => void;
      removeEventListener: (type: string, fn: (e: { key: string; preventDefault: () => void; target: unknown }) => void) => void;
    };
    const onKey = (e: { key: string; preventDefault: () => void; target: unknown }) => {
      const tag = (e.target as { tagName?: string } | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === ' ') e.preventDefault();
      keyHandler.current(e.key);
    };
    target.addEventListener('keydown', onKey);
    return () => target.removeEventListener('keydown', onKey);
  }, []);

  const close = () => (router.canGoBack() ? router.back() : router.replace(deckId ? `/flashcards/${deckId}` : '/flashcards'));
  const fade = reduceMotion ? undefined : FadeIn.duration(FADE_MS);

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top + space[3] }]}>
      <View style={[styles.header, { paddingHorizontal: gutter }]}>
        <IconButton icon={X} label="End session" onPress={close} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="title" numberOfLines={1}>
            {title}
          </Text>
          <Text variant="small" tone="secondary" tabular>
            {current ? `${answered} answered, ${leftTotal} left` : `${answered} answered`}
          </Text>
        </View>
        {current && isTablet ? (
          <View style={styles.counts}>
            <Count label="New" value={left.fresh} />
            <Count label="Learning" value={left.learning} />
            <Count label="Review" value={left.review} />
          </View>
        ) : null}
        <IconButton icon={Undo2} label="Undo last rating" disabled={!session.undo.length || busy} onPress={undo} />
      </View>
      <View style={[styles.track, { backgroundColor: colors.raised, marginHorizontal: gutter }]}>
        <View style={[styles.fill, { width: `${progress * 100}%`, backgroundColor: colors.primary }]} />
      </View>

      {!current ? (
        <StudySummary deckId={deckId} results={session.results} onUndo={session.undo.length ? undo : undefined} undoing={busy} onStudyMore={onStudyMore} />
      ) : (
        <>
          <ScrollView style={styles.root} contentContainerStyle={[styles.scroll, { paddingHorizontal: gutter }]}>
            <PressableScale
              static
              disabled={revealed}
              accessibilityRole="button"
              accessibilityLabel={revealed ? 'Card' : 'Card front. Tap to show the answer'}
              onPress={reveal}
              style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.hairline, padding: isTablet ? space[8] : space[5] }]}
            >
              <Animated.View key={`${current.id}-${answered}`} entering={fade} style={{ gap: space[5] }}>
                {session.early ? (
                  <Text variant="caption" tone="muted">
                    Learning card shown a little early because nothing else is due
                  </Text>
                ) : null}
                <CardFace text={current.front} image={current.frontImage} imageHeight={isTablet ? 280 : 200} label="Front image" />
                {revealed ? (
                  <Animated.View entering={fade} style={{ gap: space[5] }}>
                    <Divider />
                    <CardFace text={current.back} image={current.backImage} imageHeight={isTablet ? 280 : 200} label="Back image" />
                  </Animated.View>
                ) : null}
              </Animated.View>
            </PressableScale>
          </ScrollView>
          <View style={[styles.footer, { paddingHorizontal: gutter, paddingBottom: insets.bottom + space[4], borderTopColor: colors.hairline }]}>
            <View style={styles.footerInner}>
              {revealed ? (
                <RatingButtons intervals={intervals} onRate={rate} disabled={busy} />
              ) : (
                <Button label="Show answer" variant="primary" block onPress={reveal} accessibilityHint="Reveals the back of the card" style={styles.reveal} />
              )}
            </View>
          </View>
        </>
      )}
    </View>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.count} accessibilityLabel={`${value} ${label.toLowerCase()} left`}>
      <Text variant="bodyMedium" tabular>
        {value}
      </Text>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 52 },
  counts: { flexDirection: 'row', gap: space[4] },
  count: { alignItems: 'center', minWidth: 44 },
  track: { height: 3, borderRadius: 2, overflow: 'hidden', marginTop: space[3] },
  fill: { height: 3, borderRadius: 2 },
  scroll: { flexGrow: 1, justifyContent: 'center', paddingVertical: space[6] },
  card: { width: '100%', maxWidth: 820, alignSelf: 'center', borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, minHeight: 240 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space[4] },
  footerInner: { width: '100%', maxWidth: 820, alignSelf: 'center' },
  reveal: { height: 56 },
});
