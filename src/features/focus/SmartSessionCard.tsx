import { useRouter, type Href } from 'expo-router';
import { Check, ChevronRight, Play, X } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, IconButton, PressableScale, SectionHeader, SegmentedControl, Text } from '@/components/ui';
import { db } from '@/database/client';
import { loadStepInput } from '@/features/dashboard/queries';
import { loadLessonSteps } from '@/features/lessons/sessionSteps';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { useFocusStore } from '@/stores/focusStore';
import { showError } from '@/stores/overlayStore';
import { useSessionPlanStore } from '@/stores/sessionPlanStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';

import { planGoal, planSession, SESSION_LENGTHS, type SessionBlock, type SessionLength } from './smartSession';

const TABLES = ['knowledge', 'flashcards', 'practice', 'topics', 'courses', 'exams', 'recall', 'lessons'] as const;

function hrefOf(b: SessionBlock): Href | null {
  if (!b.pathname) return null;
  return (b.params ? { pathname: b.pathname, params: b.params } : b.pathname) as Href;
}

/** Pick a length, see the plan built from what is due, start it as one focus block. */
export function SmartSessionCard() {
  const focusDefaults = useSettingsStore((s) => s.settings.focus);
  const start = useFocusStore((s) => s.start);
  const attach = useSessionPlanStore((s) => s.attach);
  const [length, setLength] = useState<SessionLength>(15);
  const [starting, setStarting] = useState(false);
  const [skip, setSkip] = useState<ReadonlySet<string>>(new Set());
  const hour = Math.floor(useNow(60_000) / 3_600_000);
  const input = useQuery(async () => {
    const [due, lessons] = await Promise.all([loadStepInput(), loadLessonSteps(db())]);
    return { ...due, lessons };
  }, [...TABLES], [hour]);
  const plan = input.data ? planSession(length, input.data, skip) : null;

  const onStart = async () => {
    if (!plan) return;
    setStarting(true);
    try {
      await start({ mode: 'pomodoro', courseId: null, goal: planGoal(plan), config: { ...focusDefaults, workMinutes: plan.minutes } });
      const id = useFocusStore.getState().active?.id;
      if (id) await attach(id, plan);
    } catch (e) {
      showError(e);
    } finally {
      setStarting(false);
    }
  };

  return (
    <Card style={{ gap: space[4] }}>
      <SectionHeader
        title="Smart session"
        detail="from what is due"
        action={skip.size ? <Button label={`Restore ${skip.size} skipped`} size="sm" variant="ghost" onPress={() => setSkip(new Set())} /> : undefined}
      />
      <SegmentedControl
        accessibilityLabel="Session length"
        value={length}
        onChange={setLength}
        options={SESSION_LENGTHS.map((m) => ({ value: m, label: `${m} min` }))}
      />
      {plan ? (
        <View>
          {plan.blocks.map((b, i) => (
            <PlanRow
              key={b.key}
              block={b}
              first={i === 0}
              onSkip={b.kind === 'reflect' || b.kind === 'free' ? undefined : () => setSkip(new Set([...skip, b.key]))}
            />
          ))}
        </View>
      ) : null}
      <Button label={`Start ${length} min session`} icon={Play} variant="primary" loading={starting} disabled={!plan} onPress={onStart} />
    </Card>
  );
}

function PlanRow({
  block,
  first,
  done,
  onToggle,
  onSkip,
}: {
  block: SessionBlock;
  first: boolean;
  done?: boolean;
  onToggle?: () => void;
  onSkip?: () => void;
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const href = hrefOf(block);
  return (
    <View style={[styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline }]}>
      {onToggle ? (
        <PressableScale
          accessibilityRole="checkbox"
          accessibilityState={{ checked: !!done }}
          accessibilityLabel={`Mark ${block.title} ${done ? 'not done' : 'done'}`}
          onPress={onToggle}
          hitSlop={8}
          style={styles.checkHit}
        >
          <View style={[styles.check, { borderColor: done ? colors.primary : colors.hairlineStrong, backgroundColor: done ? colors.primary : 'transparent' }]}>
            {done ? <Check size={14} color={colors.onPrimary} strokeWidth={2.5} /> : null}
          </View>
        </PressableScale>
      ) : (
        <Text variant="mono" tone="muted" tabular style={styles.minutes}>
          {block.minutes} min
        </Text>
      )}
      <PressableScale
        static
        disabled={!href}
        accessibilityRole={href ? 'link' : undefined}
        accessibilityLabel={`${block.title}, ${block.minutes} minutes. ${block.detail}`}
        onPress={href ? () => router.push(href) : undefined}
        style={({ pressed }) => [styles.body, { backgroundColor: pressed && href ? colors.raised : 'transparent' }]}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="body" tone={done ? 'muted' : undefined} numberOfLines={1}>
            {block.title}
            {onToggle ? (
              <Text variant="body" tone="muted">
                {`  ${block.minutes} min`}
              </Text>
            ) : null}
          </Text>
          <Text variant="small" tone="secondary" numberOfLines={2}>
            {block.detail}
          </Text>
        </View>
        {href && !onSkip ? <ChevronRight size={iconSize.sm} color={colors.textMuted} strokeWidth={iconStroke} /> : null}
      </PressableScale>
      {onSkip ? <IconButton icon={X} label={`Skip ${block.title}`} onPress={onSkip} /> : null}
    </View>
  );
}

/** The running session's plan, with blocks to tick off and open. */
export function PlanChecklist({ focusId }: { focusId: string }) {
  const current = useSessionPlanStore((s) => s.current);
  const toggle = useSessionPlanStore((s) => s.toggle);
  if (!current || current.focusId !== focusId) return null;
  const doneCount = current.done.length;
  return (
    <Card>
      <SectionHeader title="Session plan" detail={`${doneCount} of ${current.plan.blocks.length} done`} />
      {current.plan.blocks.map((b, i) => (
        <PlanRow key={b.key} block={b} first={i === 0} done={current.done.includes(b.key)} onToggle={() => toggle(b.key).catch(showError)} />
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[1] },
  minutes: { width: 48 },
  body: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 52, paddingVertical: space[2], paddingHorizontal: space[2], borderRadius: radius.md },
  checkHit: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  check: { width: 20, height: 20, borderRadius: radius.xs + 1, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
