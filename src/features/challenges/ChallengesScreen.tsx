import { useRouter, type Href } from 'expo-router';
import { Check, ChevronRight, Lock } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Card, CourseTab, PressableScale, Screen, SectionHeader, Text } from '@/components/ui';
import { db } from '@/database/client';
import { challengesRepo, type ChallengeResult } from '@/database/repositories/challenges';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';
import { addDays, format, startOfWeek } from '@/utils/date';

import { buildCampaign, loadCampaignInputs, type Campaign } from './campaign';
import { dateKey, DIFFICULTIES, DIFFICULTY_BLURB, DIFFICULTY_LABELS, SOLVED_SHARE, type Difficulty } from './generators';

async function load(now: number, weekStartsOn: 0 | 1) {
  const weekStart = startOfWeek(now, weekStartsOn);
  const [week, total, inputs] = await Promise.all([
    challengesRepo.between(db(), dateKey(weekStart), dateKey(addDays(weekStart, 6))),
    challengesRepo.total(db()),
    loadCampaignInputs(db(), now),
  ]);
  return { weekStart, week, total, campaigns: inputs.map((c) => buildCampaign(c, now)) };
}

/**
 * Daily challenges and exam campaigns. Clear goals, a difficulty to choose,
 * immediate feedback and a finish line; no streaks, timers or anything that
 * is lost by skipping a day.
 */
export function ChallengesScreen() {
  const now = useNow(60_000);
  const hour = Math.floor(now / 3_600_000);
  const weekStartsOn = useSettingsStore((s) => s.settings.weekStartsOn);
  const { data } = useQuery(() => load(now, weekStartsOn), ['challenges', 'exams', 'knowledge', 'practice'], [hour, weekStartsOn]);
  const today = dateKey(now);
  const todays = new Map((data?.week ?? []).filter((r) => r.day === today).map((r) => [r.difficulty, r]));

  return (
    <Screen back title="Challenges" subtitle="A short set of problems each day, and a plan for every exam in the next two months.">
      <View style={styles.page}>
        <View style={{ gap: space[3] }}>
          <SectionHeader title="Today" detail={format.shortDate(now)} />
          <View style={styles.tiles}>
            {DIFFICULTIES.map((d) => (
              <DifficultyTile key={d} difficulty={d} result={todays.get(d) ?? null} />
            ))}
          </View>
        </View>

        {data ? <Week weekStart={data.weekStart} week={data.week} today={today} total={data.total} /> : null}

        <View style={{ gap: space[3] }}>
          <SectionHeader title="Campaigns" detail={data ? String(data.campaigns.length) : undefined} />
          {data && !data.campaigns.length ? (
            <Text variant="small" tone="secondary">
              Add an exam to a course and its campaign appears here: stages from mapping the scope to a final recall, read from what you already do.
            </Text>
          ) : null}
          {data?.campaigns.map((c) => (
            <CampaignCard key={c.input.examId} campaign={c} />
          ))}
        </View>
      </View>
    </Screen>
  );
}

function DifficultyTile({ difficulty, result }: { difficulty: Difficulty; result: ChallengeResult | null }) {
  const router = useRouter();
  const { colors } = useTheme();
  const solved = result != null && result.score >= SOLVED_SHARE;
  const status = result ? `${solved ? 'Solved' : 'Finished'} · ${Math.round(result.score * 100)}%` : 'Not played yet';
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${DIFFICULTY_LABELS[difficulty]} challenge. ${status}`}
      onPress={() => router.push({ pathname: '/challenge', params: { difficulty } })}
      style={styles.tile}
    >
      <Card style={[styles.tileCard, solved && { borderColor: colors.accent }]}>
        <View style={styles.tileHead}>
          <Text variant="title" style={{ flex: 1 }}>
            {DIFFICULTY_LABELS[difficulty]}
          </Text>
          {solved ? <Check size={iconSize.md} color={colors.accent} strokeWidth={iconStroke} /> : <ChevronRight size={iconSize.md} color={colors.textMuted} strokeWidth={iconStroke} />}
        </View>
        <Text variant="small" tone="secondary" style={{ flex: 1 }}>
          {DIFFICULTY_BLURB[difficulty]}
        </Text>
        <Text variant="mono" tone={solved ? 'accent' : 'muted'} tabular>
          {status}
        </Text>
      </Card>
    </PressableScale>
  );
}

function Week({ weekStart, week, today, total }: { weekStart: number; week: ChallengeResult[]; today: string; total: number }) {
  const { colors } = useTheme();
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  return (
    <View style={{ gap: space[3] }}>
      <SectionHeader title="This week" detail={`${total} finished in all`} />
      <View style={styles.week} accessibilityRole="summary">
        {days.map((d) => {
          const key = dateKey(d);
          const played = week.filter((r) => r.day === key);
          const isToday = key === today;
          return (
            <View
              key={key}
              style={styles.day}
              accessibilityLabel={`${format.weekday(d)}: ${played.length ? played.map((r) => `${DIFFICULTY_LABELS[r.difficulty]} ${Math.round(r.score * 100)}%`).join(', ') : 'nothing played'}`}
            >
              <Text variant="caption" tone={isToday ? 'primary' : 'muted'}>
                {format.weekdayShort(d)}
              </Text>
              <View style={styles.dots}>
                {DIFFICULTIES.map((diff) => {
                  const r = played.find((p) => p.difficulty === diff);
                  return (
                    <View
                      key={diff}
                      style={[
                        styles.dot,
                        { borderColor: colors.hairline },
                        r ? { backgroundColor: r.score >= SOLVED_SHARE ? colors.accent : colors.textMuted, borderColor: 'transparent' } : null,
                      ]}
                    />
                  );
                })}
              </View>
              {isToday ? <View style={[styles.todayRule, { backgroundColor: colors.accent }]} /> : <View style={styles.todayRule} />}
            </View>
          );
        })}
      </View>
      <Text variant="caption" tone="muted">
        One dot per difficulty, filled when finished. Days you skip stay empty; nothing resets.
      </Text>
    </View>
  );
}

function CampaignCard({ campaign: c }: { campaign: Campaign }) {
  const router = useRouter();
  const { colors } = useTheme();
  const total = c.stages.length;
  return (
    <Card style={{ gap: space[3] }}>
      <PressableScale accessibilityRole="button" onPress={() => router.push({ pathname: '/exam-center', params: { examId: c.input.examId } })} style={styles.campaignHead}>
        {c.input.courseColor ? <CourseTab color={c.input.courseColor} height={40} /> : null}
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="title">{c.input.title}</Text>
          <Text variant="small" tone="secondary">
            {`${c.input.courseName} · ${c.daysLeft === 0 ? 'today' : c.daysLeft === 1 ? 'tomorrow' : `in ${c.daysLeft} days`}`}
          </Text>
        </View>
        <Text variant="mono" tone="muted" tabular>{`${c.done} of ${total}`}</Text>
      </PressableScale>
      <View style={[styles.track, { backgroundColor: colors.raised }]} accessibilityLabel={`${c.done} of ${total} stages done`}>
        <View style={[styles.fill, { width: `${(c.done / total) * 100}%`, backgroundColor: colors.accent }]} />
      </View>
      <View style={{ gap: 2 }}>
        {c.stages.map((s) => (
          <PressableScale
            key={s.id}
            accessibilityRole="button"
            accessibilityLabel={`${s.title}. ${s.done ? 'Done' : s.locked ? 'Not open yet' : 'Open'}. ${s.detail}`}
            disabled={s.locked}
            onPress={() => router.push(s.href as Href)}
            style={styles.stage}
          >
            <View style={[styles.stageMark, { borderColor: s.done ? colors.accent : colors.hairline, backgroundColor: s.done ? colors.accentSoft : 'transparent' }]}>
              {s.done ? (
                <Check size={14} color={colors.accent} strokeWidth={iconStroke} />
              ) : s.locked ? (
                <Lock size={12} color={colors.textMuted} strokeWidth={iconStroke} />
              ) : null}
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="label" tone={s.locked ? 'muted' : undefined}>
                {s.title}
              </Text>
              <Text variant="caption" tone="muted">
                {s.detail}
              </Text>
            </View>
            {!s.done && !s.locked && s.progress > 0 && s.progress < 1 ? (
              <Text variant="mono" tone="muted" tabular>
                {`${Math.round(s.progress * 100)}%`}
              </Text>
            ) : null}
          </PressableScale>
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  page: { maxWidth: 920, width: '100%', alignSelf: 'flex-start', gap: space[6] },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
  tile: { flexGrow: 1, flexBasis: 220 },
  tileCard: { gap: space[2], minHeight: 140 },
  tileHead: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  week: { flexDirection: 'row', gap: space[2] },
  day: { flex: 1, alignItems: 'center', gap: space[2], paddingVertical: space[2] },
  dots: { flexDirection: 'row', gap: 4 },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1 },
  todayRule: { height: 2, width: 16, borderRadius: 1 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  campaignHead: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  stage: { flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[2], borderRadius: radius.sm, minHeight: 48 },
  stageMark: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
