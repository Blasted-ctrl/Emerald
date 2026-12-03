import { useRouter } from 'expo-router';
import { Check, Lock, Minus, Plus, Puzzle, RotateCcw, Trophy, X } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Divider, EmptyState, IconButton, PressableScale, Screen, SectionHeader, Text } from '@/components/ui';
import { db } from '@/database/client';
import { progressRepo, type Quest } from '@/database/repositories/progress';
import { Meter } from '@/features/analytics/charts';
import { useLayout } from '@/hooks/useLayout';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { showError } from '@/stores/overlayStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { formatMinutes, startOfWeek } from '@/utils/date';

import { Avatar, Banner, RankEmblem } from './art';
import {
  ACHIEVEMENTS,
  QUEST_TEMPLATES,
  RANKS,
  SHOP,
  availableTitles,
  questLabel,
  rankFor,
  totalXp,
  type ShopItem,
} from './rules';

async function loadProfile(now: number, weekStartsOn: 0 | 1) {
  const d = db();
  const days = await progressRepo.activity(d);
  const week = days.filter((x) => x.day >= startOfWeek(now, weekStartsOn));
  const [balance, unlocked, owned, prefs, quests, subjects] = await Promise.all([
    progressRepo.balance(d),
    progressRepo.unlocked(d),
    progressRepo.inventory(d),
    progressRepo.profile(d),
    progressRepo.currentQuests(d, now, weekStartsOn),
    progressRepo.subjects(d),
  ]);
  return { xp: totalXp(days), weekXp: totalXp(week).total, balance, unlocked, owned, prefs, quests, subjects };
}

export function ProfileScreen() {
  const router = useRouter();
  const { twoColumns } = useLayout();
  const settings = useSettingsStore((s) => s.settings);
  // Quests roll over at local midnight; minute resolution is enough.
  const now = useNow(60_000);
  const { data, error } = useQuery(() => loadProfile(now, settings.weekStartsOn), ['progress', 'sessions', 'flashcards', 'practice', 'courses'], [now, settings.weekStartsOn]);

  if (error) return <Screen title="Profile"><EmptyState icon={Trophy} title="Could not load your progress" body={error.message} /></Screen>;
  if (!data) return <Screen title="Profile">{null}</Screen>;

  const { rank, next, progress } = rankFor(data.xp.total);
  const rankIndex = RANKS.indexOf(rank);
  const titles = availableTitles(rankIndex, new Set(data.unlocked.keys()));
  const title = data.prefs.title && titles.includes(data.prefs.title) ? data.prefs.title : rank.label;

  return (
    <Screen title="Profile" actions={<Button label="Challenges" icon={Puzzle} onPress={() => router.push('/challenges')} />}>
      <View style={{ gap: space[6] }}>
        <Card padded={false} style={styles.hero}>
          <Banner id={data.prefs.banner} />
          <View style={styles.heroBody}>
            <View style={styles.avatarWrap}>
              <Avatar name={settings.displayName} frame={data.prefs.frame} size={84} />
            </View>
            <View style={{ flex: 1, minWidth: 200, gap: 2, paddingTop: space[3] }}>
              <Text variant="heading">{settings.displayName || 'Your profile'}</Text>
              <Text variant="small" tone="secondary">{title}</Text>
            </View>
            <View style={styles.rankBox}>
              <RankEmblem rank={rank} size={52} />
              <View style={{ gap: space[1], minWidth: 180, flex: 1 }}>
                <View style={styles.between}>
                  <Text variant="bodyMedium">{rank.label}</Text>
                  <Text variant="small" tone="muted" tabular>
                    {next ? `${(next.minXp - data.xp.total).toLocaleString()} XP to ${next.label}` : 'Highest rank'}
                  </Text>
                </View>
                <Meter value={progress} />
              </View>
            </View>
          </View>
          <Divider />
          <View style={styles.stats}>
            <Stat label="Total XP" value={data.xp.total.toLocaleString()} />
            <Stat label="This week" value={`${data.weekXp.toLocaleString()} XP`} />
            <Stat label="Facets" value={data.balance.toLocaleString()} accent />
            <Stat label="Achievements" value={`${data.unlocked.size} of ${ACHIEVEMENTS.length}`} />
          </View>
        </Card>

        <View style={[styles.columns, !twoColumns && styles.stack]}>
          <View style={[styles.col, { gap: space[6] }]}>
            <QuestsCard quests={data.quests} />
            <Card>
              <SectionHeader title="Where XP comes from" />
              <Text variant="small" tone="secondary" style={{ marginBottom: space[3] }}>
                XP counts real study: one per minute (up to 240 a day), one per flashcard review (up to 120 a day) and up to 40 per finished practice exam (three a day). Mastery is measured separately, from what you can do.
              </Text>
              <Breakdown label="Study time" value={data.xp.study} total={data.xp.total} />
              <Breakdown label="Flashcard reviews" value={data.xp.reviews} total={data.xp.total} />
              <Breakdown label="Practice exams" value={data.xp.practice} total={data.xp.total} />
            </Card>
            <Card>
              <SectionHeader title="Subjects" detail="All time" />
              {data.subjects.length === 0 ? (
                <Text variant="small" tone="muted">Study time logged against a course appears here.</Text>
              ) : (
                data.subjects.slice(0, 8).map((s) => (
                  <View key={s.id} style={styles.subject}>
                    <View style={[styles.dot, { backgroundColor: s.color }]} />
                    <Text variant="body" style={{ flex: 1 }} numberOfLines={1}>{s.name}</Text>
                    <Text variant="small" tone="secondary" tabular>{formatMinutes(Math.round(s.minutes))}</Text>
                  </View>
                ))
              )}
            </Card>
          </View>
          <View style={[styles.col, { gap: space[6] }]}>
            <Card>
              <SectionHeader title="Title and rank" />
              <View style={styles.chips}>
                {titles.map((t) => (
                  <Chip key={t} label={t} selected={t === title} onPress={() => mutate(['progress'], () => progressRepo.setProfile(db(), { title: t })).catch(showError)} />
                ))}
              </View>
              <View style={styles.ranks}>
                {RANKS.map((r, i) => (
                  <View key={r.id} style={styles.rankCell} accessibilityLabel={`${r.label}, ${r.minXp.toLocaleString()} XP${i > rankIndex ? ', not reached' : ''}`}>
                    <RankEmblem rank={r} size={32} locked={i > rankIndex} />
                    <Text variant="caption" tone={i > rankIndex ? 'muted' : 'secondary'}>{r.label}</Text>
                  </View>
                ))}
              </View>
            </Card>
            <AchievementsCard unlocked={data.unlocked} />
            <ShopCard balance={data.balance} owned={data.owned} banner={data.prefs.banner} frame={data.prefs.frame} />
          </View>
        </View>
      </View>
    </Screen>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <View style={styles.stat}>
      <Text variant="small" tone="secondary">{label}</Text>
      <Text variant="figure" tone={accent ? 'accent' : 'primary'} tabular>{value}</Text>
    </View>
  );
}

function Breakdown({ label, value, total }: { label: string; value: number; total: number }) {
  return (
    <View style={{ gap: space[1], marginTop: space[2] }}>
      <View style={styles.between}>
        <Text variant="small">{label}</Text>
        <Text variant="small" tone="secondary" tabular>{value.toLocaleString()} XP</Text>
      </View>
      <Meter value={total ? value / total : 0} />
    </View>
  );
}

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, { borderColor: selected ? colors.primary : colors.hairlineStrong, backgroundColor: selected ? colors.accentSoft : 'transparent' }]}
    >
      <Text variant="small" tone={selected ? 'accent' : 'secondary'}>{label}</Text>
    </PressableScale>
  );
}

function QuestsCard({ quests }: { quests: Quest[] }) {
  const daily = quests.filter((q) => q.period === 'daily');
  const weekly = quests.filter((q) => q.period === 'weekly');
  return (
    <Card>
      <SectionHeader title="Quests" />
      <Text variant="small" tone="secondary">Suggestions, not obligations: change a target or dismiss a quest. Skipping a day costs nothing.</Text>
      {quests.length === 0 ? <Text variant="small" tone="muted">Quests appear here each day.</Text> : null}
      {daily.length ? <Text variant="label" tone="secondary" style={styles.groupLabel}>Today</Text> : null}
      {daily.map((q) => <QuestRow key={q.id} quest={q} />)}
      {weekly.length ? <Text variant="label" tone="secondary" style={styles.groupLabel}>This week</Text> : null}
      {weekly.map((q) => <QuestRow key={q.id} quest={q} />)}
    </Card>
  );
}

function QuestRow({ quest: q }: { quest: Quest }) {
  const { colors } = useTheme();
  const t = QUEST_TEMPLATES[q.kind];
  const done = q.status === 'completed';
  const dismissed = q.status === 'dismissed';
  const setTarget = (target: number) =>
    mutate(['progress'], () => progressRepo.setQuestTarget(db(), q.id, target)).catch(showError);
  return (
    <View style={[styles.quest, { opacity: dismissed ? 0.55 : 1 }]}>
      <View style={[styles.questCheck, { borderColor: done ? colors.primary : colors.hairlineStrong, backgroundColor: done ? colors.primary : 'transparent' }]}>
        {done ? <Check size={14} strokeWidth={2.5} color={colors.onPrimary} /> : null}
      </View>
      <View style={{ flex: 1, gap: space[1] }}>
        <View style={styles.between}>
          <Text variant="body" numberOfLines={1} style={{ flex: 1 }}>{questLabel(q.kind, q.target)}</Text>
          <Text variant="small" tone="muted" tabular>{q.reward} Facets</Text>
        </View>
        <View style={styles.between}>
          <View style={{ flex: 1 }}>{dismissed ? null : <Meter value={q.target ? q.progress / q.target : 0} />}</View>
          <Text variant="small" tone="secondary" tabular>
            {dismissed ? 'Dismissed' : `${Math.min(q.progress, q.target)} of ${q.target} ${t.unit}`}
          </Text>
        </View>
      </View>
      {q.status === 'active' ? (
        <View style={styles.questActions}>
          <IconButton icon={Minus} label="Lower target" size={36} onPress={() => setTarget(q.target - t.step)} disabled={q.target <= t.min} />
          <IconButton icon={Plus} label="Raise target" size={36} onPress={() => setTarget(q.target + t.step)} disabled={q.target >= t.max} />
          <IconButton icon={X} label="Dismiss quest" size={36} onPress={() => mutate(['progress'], () => progressRepo.dismissQuest(db(), q.id)).catch(showError)} />
        </View>
      ) : dismissed ? (
        <IconButton icon={RotateCcw} label="Restore quest" size={36} onPress={() => mutate(['progress'], () => progressRepo.restoreQuest(db(), q.id)).catch(showError)} />
      ) : null}
    </View>
  );
}

function AchievementsCard({ unlocked }: { unlocked: Map<string, number> }) {
  const { colors } = useTheme();
  const { contentWidth } = useLayout();
  const cols = contentWidth >= 1000 ? 2 : 1;
  return (
    <Card>
      <SectionHeader title="Achievements" detail={`${unlocked.size} of ${ACHIEVEMENTS.length}`} />
      <View style={styles.grid}>
        {ACHIEVEMENTS.map((a) => {
          const at = unlocked.get(a.id);
          return (
            <View key={a.id} style={[styles.achievement, { width: cols === 2 ? '48.5%' : '100%', borderColor: colors.hairline, opacity: at ? 1 : 0.6 }]}>
              {at ? <Trophy size={18} strokeWidth={1.75} color={colors.accent} /> : <Lock size={18} strokeWidth={1.75} color={colors.textMuted} />}
              <View style={{ flex: 1 }}>
                <Text variant="bodyMedium" numberOfLines={1}>{a.title}</Text>
                <Text variant="small" tone="secondary" numberOfLines={2}>
                  {a.description}
                  {at ? ` · ${new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : ` · ${a.reward} Facets`}
                </Text>
              </View>
            </View>
          );
        })}
      </View>
    </Card>
  );
}

function ShopCard({ balance, owned, banner, frame }: { balance: number; owned: Set<string>; banner: string; frame: string }) {
  const { colors } = useTheme();
  const act = (item: ShopItem) => {
    if (owned.has(item.id)) {
      const patch = item.kind === 'banner' ? { banner: item.id } : { frame: item.id };
      mutate(['progress'], () => progressRepo.setProfile(db(), patch)).catch(showError);
    } else {
      mutate(['progress'], () => progressRepo.purchase(db(), item.id)).catch(showError);
    }
  };
  return (
    <Card>
      <SectionHeader title="Cosmetics" detail={`${balance} Facets`} />
      <Text variant="small" tone="secondary" style={{ marginBottom: space[3] }}>Facets come from quests and achievements only. Nothing here is sold for money or left to chance.</Text>
      {(['banner', 'frame'] as const).map((kind) => (
        <View key={kind} style={{ gap: space[2], marginBottom: space[4] }}>
          <Text variant="label" tone="secondary">{kind === 'banner' ? 'Banners' : 'Avatar frames'}</Text>
          {SHOP.filter((i) => i.kind === kind).map((item) => {
            const equipped = item.id === banner || item.id === frame;
            const has = owned.has(item.id);
            return (
              <View key={item.id} style={[styles.shopRow, { borderColor: equipped ? colors.primary : colors.hairline }]}>
                <View style={[styles.shopPreview, { borderColor: colors.hairline }]}>
                  {kind === 'banner' ? <Banner id={item.id} height={36} /> : <Avatar name="E" frame={item.id} size={36} />}
                </View>
                <Text variant="body" style={{ flex: 1 }}>{item.label}</Text>
                {equipped ? (
                  <Text variant="small" tone="accent">In use</Text>
                ) : (
                  <Button
                    size="sm"
                    variant={has ? 'secondary' : 'primary'}
                    label={has ? 'Use' : `${item.price} Facets`}
                    disabled={!has && balance < item.price}
                    onPress={() => act(item)}
                    accessibilityHint={has ? `Use the ${item.label} ${kind}` : `Unlock ${item.label} for ${item.price} Facets`}
                  />
                )}
              </View>
            );
          })}
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  hero: { overflow: 'hidden' },
  heroBody: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[4], paddingHorizontal: space[5], paddingBottom: space[4] },
  avatarWrap: { marginTop: -36 },
  rankBox: { flexDirection: 'row', alignItems: 'center', gap: space[3], minWidth: 260, flexGrow: 1, flexBasis: 300, paddingTop: space[3] },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[3] },
  stats: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: space[5], paddingVertical: space[4], rowGap: space[3] },
  stat: { flexGrow: 1, flexBasis: 110, gap: 2 },
  columns: { flexDirection: 'row', gap: space[6], alignItems: 'flex-start' },
  stack: { flexDirection: 'column', alignItems: 'stretch' },
  col: { flex: 1, minWidth: 0, alignSelf: 'stretch' },
  groupLabel: { marginTop: space[3], marginBottom: space[1] },
  quest: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 56, paddingVertical: space[2] },
  questCheck: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  questActions: { flexDirection: 'row', gap: 2 },
  subject: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 36 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { minHeight: 36, paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, justifyContent: 'center' },
  ranks: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3], marginTop: space[4] },
  rankCell: { alignItems: 'center', gap: space[1], width: 64 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], justifyContent: 'space-between' },
  achievement: { flexDirection: 'row', alignItems: 'center', gap: space[3], padding: space[3], borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  shopRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], padding: space[2], borderRadius: radius.md, borderWidth: 1 },
  shopPreview: { width: 96, height: 36, borderRadius: radius.sm, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
});
