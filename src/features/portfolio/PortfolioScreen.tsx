import { useRouter } from 'expo-router';
import { BookMarked, Pin, PinOff, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, CourseTab, EmptyState, IconButton, PressableScale, Screen, SegmentedControl, Text } from '@/components/ui';
import { db } from '@/database/client';
import { PORTFOLIO_KIND_LABELS, PORTFOLIO_KINDS, portfolioRepo, type Milestone, type PortfolioEntry, type PortfolioKind } from '@/database/repositories/portfolio';
import { FilterChips } from '@/features/flashcards/FilterChips';
import { ACHIEVEMENTS } from '@/features/progress/rules';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconStroke, radius, space } from '@/theme/tokens';
import { format } from '@/utils/date';

import { groupByMonth, KIND_ICONS } from './kinds';

type View_ = 'kept' | 'suggested';
type KindFilter = 'all' | PortfolioKind;

const ACHIEVEMENT_INFO = new Map(ACHIEVEMENTS.map((a) => [a.id, { title: a.title, description: a.description }]));

async function load() {
  const [entries, milestones, collections] = await Promise.all([
    portfolioRepo.list(db()),
    portfolioRepo.milestones(db(), ACHIEVEMENT_INFO),
    portfolioRepo.collections(db()),
  ]);
  return { entries, milestones, collections };
}

/**
 * The portfolio: work the student chose to keep, on a timeline. Milestones
 * found in their records (resolved mistakes, strong exams, concepts reached
 * Proficient) are offered as suggestions and only join when kept.
 */
export function PortfolioScreen() {
  const router = useRouter();
  const [view, setView] = useState<View_>('kept');
  const [kind, setKind] = useState<KindFilter>('all');
  const [collection, setCollection] = useState<string>('');
  const { data } = useQuery(load, ['portfolio', 'knowledge', 'practice', 'progress', 'courses']);

  const entries = (data?.entries ?? []).filter((e) => (kind === 'all' || e.kind === kind) && (!collection || e.collection === collection));
  const pinned = entries.filter((e) => e.pinned);
  const timeline = groupByMonth(
    entries.filter((e) => !e.pinned),
    (e) => e.occurredAt,
  );
  const milestones = data?.milestones ?? [];
  const kindsPresent = PORTFOLIO_KINDS.filter((k) => data?.entries.some((e) => e.kind === k));

  return (
    <Screen
      title="Portfolio"
      subtitle="Work worth keeping: solutions, derivations, projects and the moments things clicked."
      actions={<Button label="Add" icon={Plus} variant="primary" onPress={() => router.push('/portfolio-form')} />}
    >
      <View style={styles.page}>
        <SegmentedControl
          accessibilityLabel="Show"
          value={view}
          onChange={setView}
          options={[
            { value: 'kept', label: `Kept · ${data?.entries.length ?? 0}` },
            { value: 'suggested', label: `Suggested · ${milestones.length}` },
          ]}
        />

        {!data ? null : view === 'suggested' ? (
          milestones.length ? (
            <View style={{ gap: space[3] }}>
              <Text variant="small" tone="secondary">
                Found in your mistake journal, practice exams, knowledge map, achievements and Lab. Keep the ones that matter; the rest stay here.
              </Text>
              {groupByMonth(milestones, (m) => m.occurredAt).map((g) => (
                <MonthGroup key={g.key} at={g.at}>
                  {g.items.map((m) => (
                    <MilestoneRow key={m.key} milestone={m} />
                  ))}
                </MonthGroup>
              ))}
            </View>
          ) : (
            <EmptyState
              icon={BookMarked}
              title="No milestones yet"
              body="Resolving a mistake, scoring 85% or more on a practice exam, or reaching Proficient on a concept shows up here to keep."
            />
          )
        ) : data.entries.length ? (
          <View style={{ gap: space[4] }}>
            {kindsPresent.length > 1 ? (
              <FilterChips
                accessibilityLabel="Kind"
                value={kind}
                onChange={setKind}
                options={[{ value: 'all' as KindFilter, label: 'All' }, ...kindsPresent.map((k) => ({ value: k as KindFilter, label: PORTFOLIO_KIND_LABELS[k] }))]}
              />
            ) : null}
            {data.collections.length ? (
              <FilterChips
                accessibilityLabel="Collection"
                value={collection}
                onChange={setCollection}
                options={[{ value: '', label: 'Every collection' }, ...data.collections.map((c) => ({ value: c, label: c }))]}
              />
            ) : null}
            {pinned.length ? (
              <MonthGroup label="Pinned">
                {pinned.map((e) => (
                  <EntryRow key={e.id} entry={e} />
                ))}
              </MonthGroup>
            ) : null}
            {timeline.map((g) => (
              <MonthGroup key={g.key} at={g.at}>
                {g.items.map((e) => (
                  <EntryRow key={e.id} entry={e} />
                ))}
              </MonthGroup>
            ))}
            {!entries.length ? (
              <Text variant="small" tone="muted">
                Nothing matches these filters.
              </Text>
            ) : null}
          </View>
        ) : (
          <View style={{ gap: space[4] }}>
            <EmptyState
              icon={BookMarked}
              title="Nothing kept yet"
              body="Add a hard solution, a derivation you worked out, a project or an explanation you are proud of. It stays on this device with its date and course."
            />
            {milestones.length ? (
              <Button label={`See ${milestones.length} suggested milestone${milestones.length === 1 ? '' : 's'}`} onPress={() => setView('suggested')} style={{ alignSelf: 'center' }} />
            ) : null}
          </View>
        )}
      </View>
    </Screen>
  );
}

function MonthGroup({ at, label, children }: { at?: number; label?: string; children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space[1] }}>
      <Text variant="label" tone="secondary" style={styles.month}>
        {label ?? format.monthYear(at!)}
      </Text>
      <View style={[styles.rail, { borderColor: colors.hairline }]}>{children}</View>
    </View>
  );
}

function EntryRow({ entry }: { entry: PortfolioEntry }) {
  const router = useRouter();
  const { colors } = useTheme();
  const Icon = KIND_ICONS[entry.kind];
  const meta = [PORTFOLIO_KIND_LABELS[entry.kind], entry.courseName, entry.collection || null, format.shortDate(entry.occurredAt)].filter(Boolean).join(' · ');
  return (
    <View style={styles.rowWrap}>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={`${entry.title}, ${meta}`}
        onPress={() => router.push({ pathname: '/portfolio-form', params: { id: entry.id } })}
        style={styles.row}
      >
        {entry.courseColor ? <CourseTab color={entry.courseColor} height={36} /> : null}
        <Icon size={18} color={colors.textSecondary} strokeWidth={iconStroke} style={{ marginTop: 2 }} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="label" numberOfLines={2}>
            {entry.title}
          </Text>
          {entry.body ? (
            <Text variant="small" tone="secondary" numberOfLines={2}>
              {entry.body}
            </Text>
          ) : null}
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {meta}
          </Text>
        </View>
      </PressableScale>
      <IconButton
        icon={entry.pinned ? PinOff : Pin}
        label={entry.pinned ? 'Unpin' : 'Pin to the top'}
        selected={entry.pinned}
        tone={entry.pinned ? 'accent' : 'default'}
        size={36}
        onPress={() => mutate(['portfolio'], () => portfolioRepo.setPinned(db(), entry.id, !entry.pinned))}
      />
    </View>
  );
}

function MilestoneRow({ milestone: m }: { milestone: Milestone }) {
  const router = useRouter();
  const { colors } = useTheme();
  const Icon = KIND_ICONS[m.kind];
  const keep = () =>
    router.push({
      pathname: '/portfolio-form',
      params: {
        kind: m.kind,
        title: m.title,
        body: m.detail,
        occurredAt: String(m.occurredAt),
        sourceKind: m.sourceKind,
        sourceId: m.sourceId,
        ...(m.courseId ? { courseId: m.courseId } : {}),
        ...(m.conceptId ? { conceptId: m.conceptId } : {}),
      },
    });
  return (
    <View style={styles.rowWrap}>
      <View style={styles.row}>
        <Icon size={18} color={colors.textSecondary} strokeWidth={iconStroke} style={{ marginTop: 2 }} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="label" numberOfLines={2}>
            {m.title}
          </Text>
          <Text variant="small" tone="secondary" numberOfLines={2}>
            {m.detail}
          </Text>
          <Text variant="caption" tone="muted">
            {format.shortDate(m.occurredAt)}
          </Text>
        </View>
      </View>
      <Button label="Keep" size="sm" onPress={keep} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { maxWidth: 760, width: '100%', alignSelf: 'flex-start', gap: space[4] },
  month: { paddingHorizontal: space[1] },
  rail: { borderLeftWidth: 1, marginLeft: space[2], paddingLeft: space[1], gap: 2 },
  rowWrap: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingRight: space[1], borderRadius: radius.md },
  row: { flex: 1, flexDirection: 'row', gap: space[3], alignItems: 'flex-start', paddingHorizontal: space[3], paddingVertical: space[3], borderRadius: radius.md, minHeight: 56 },
});
