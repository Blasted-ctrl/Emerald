import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronLeft, Plus, Search, Sigma, Star, X } from 'lucide-react-native';
import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { RichText } from '@/components/rich';
import { Button, EmptyState, IconButton, PressableScale, Screen, Text } from '@/components/ui';
import { db } from '@/database/client';
import { FORMULA_KIND_LABELS, FORMULA_KINDS, formulasRepo, type Formula, type FormulaKind } from '@/database/repositories/formulas';
import { FilterChips } from '@/features/flashcards/FilterChips';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, iconSize, iconStroke, radius, space } from '@/theme/tokens';

import { FormulaDetail } from './FormulaDetail';
import { installStarterFormulas } from './install';

type KindFilter = 'all' | 'starred' | FormulaKind;

const SIDE_MIN = 380;
const SIDE_MAX = 480;

/** Groups by domain, in the order the repository returns (starred first). */
function groupByDomain(list: readonly Formula[]): { domain: string; items: Formula[] }[] {
  const groups = new Map<string, Formula[]>();
  for (const f of list) {
    const key = f.domain || 'Other';
    const g = groups.get(key);
    if (g) g.push(f);
    else groups.set(key, [f]);
  }
  return [...groups.entries()].map(([domain, items]) => ({ domain, items }));
}

export function FormulasScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { twoColumns, contentWidth } = useLayout();
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search.trim());
  const [kind, setKind] = useState<KindFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(params.id ?? null);
  const [lastParam, setLastParam] = useState(params.id);
  if (params.id !== lastParam) {
    setLastParam(params.id);
    if (params.id) setSelectedId(params.id);
  }

  const all = useQuery(() => formulasRepo.list(db()), ['formulas', 'courses']);
  const filtered = useQuery(
    () =>
      formulasRepo.list(db(), {
        query,
        kind: kind === 'all' || kind === 'starred' ? null : kind,
        favourites: kind === 'starred',
      }),
    ['formulas', 'courses'],
    [query, kind],
  );
  const byId = useMemo(() => new Map((all.data ?? []).map((f) => [f.id, f])), [all.data]);
  const selected = selectedId ? (byId.get(selectedId) ?? null) : null;
  const sideWidth = Math.min(SIDE_MAX, Math.max(SIDE_MIN, Math.round(contentWidth * 0.42)));
  const [installing, setInstalling] = useState(false);

  const addStarter = async () => {
    setInstalling(true);
    try {
      const n = await mutate(['formulas'], () => installStarterFormulas(db()));
      showToast({ message: n ? `${n} entries added` : 'The starter set is already in your library' });
    } catch (e) {
      showError(e);
    } finally {
      setInstalling(false);
    }
  };

  const scroll = (children: ReactNode, style?: object, paneStyle?: object) => (
    <ScrollView style={[styles.fill, paneStyle]} contentContainerStyle={[{ paddingBottom: insets.bottom + space[12] }, style]} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );

  const list = (
    <View style={{ gap: space[5] }}>
      {groupByDomain(filtered.data ?? []).map((g) => (
        <View key={g.domain} style={{ gap: space[1] }}>
          <Text variant="label" tone="muted" style={{ marginBottom: space[1] }}>
            {g.domain}
          </Text>
          {g.items.map((f) => (
            <FormulaRow key={f.id} formula={f} selected={f.id === selected?.id} onPress={() => setSelectedId(f.id)} />
          ))}
        </View>
      ))}
      {filtered.data && !filtered.data.length ? (
        <Text variant="small" tone="muted">
          Nothing matches. Search looks at names, formulas, what they are for and variable meanings.
        </Text>
      ) : null}
    </View>
  );

  let body: ReactNode;
  if (all.loading) body = null;
  else if (!all.data?.length) {
    body = scroll(
      <EmptyState
        icon={Sigma}
        title="Your formula library is empty"
        body="Keep each formula with what it is for, its variables and units, when it holds, where it comes from, an example and the mistakes to avoid. Start from a small set of standard results or add your own."
        action={
          <View style={styles.firstActions}>
            <Button label="Add the starter set" variant="primary" loading={installing} onPress={addStarter} />
            <Button label="New formula" icon={Plus} onPress={() => router.push('/formula-form')} />
          </View>
        }
      />,
    );
  } else if (twoColumns) {
    body = (
      <View style={styles.split}>
        {scroll(list, styles.listPad, styles.listPane)}
        <View style={[styles.side, { width: sideWidth, borderColor: colors.hairline, backgroundColor: colors.surface }]}>
          {selected ? (
            scroll(<FormulaDetail key={selected.id} formula={selected} byId={byId} onSelect={setSelectedId} onClose={() => setSelectedId(null)} />, { padding: space[5] })
          ) : (
            <View style={styles.sideEmpty}>
              <Text variant="bodyMedium">Select an entry</Text>
              <Text variant="small" tone="secondary">
                Its variables, conditions, derivation, an example, common mistakes and related entries appear here, with a quick self-check.
              </Text>
            </View>
          )}
        </View>
      </View>
    );
  } else if (selected) {
    body = scroll(
      <View style={{ gap: space[4] }}>
        <Button label="Back to library" size="sm" variant="ghost" icon={ChevronLeft} onPress={() => setSelectedId(null)} style={{ marginLeft: -space[3] }} />
        <FormulaDetail key={selected.id} formula={selected} byId={byId} onSelect={setSelectedId} />
      </View>,
    );
  } else {
    body = scroll(list, styles.listPad, styles.listPane);
  }

  const starredCount = (all.data ?? []).filter((f) => f.favourite).length;

  return (
    <Screen
      title="Formulas"
      subtitle={all.data?.length ? `${all.data.length} entries` : undefined}
      scroll={false}
      actions={
        <View style={styles.headActions}>
          <Button label="Check my maths" onPress={() => router.push('/verify')} />
          <Button label="New formula" variant="primary" icon={Plus} onPress={() => router.push('/formula-form')} />
        </View>
      }
      toolbar={
        all.data?.length ? (
          <View style={styles.toolbar}>
            <View style={[styles.search, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
              <Search size={iconSize.sm} color={colors.textMuted} strokeWidth={iconStroke} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search formulas"
                placeholderTextColor={colors.textMuted}
                accessibilityLabel="Search formulas"
                returnKeyType="search"
                style={[styles.searchInput, { color: colors.text }]}
              />
              {search ? <IconButton icon={X} label="Clear search" size={32} onPress={() => setSearch('')} /> : null}
            </View>
            <FilterChips
              accessibilityLabel="Kind"
              value={kind}
              onChange={setKind}
              options={[
                { value: 'all', label: 'All' },
                ...(starredCount ? [{ value: 'starred' as const, label: `Starred ${starredCount}` }] : []),
                ...FORMULA_KINDS.map((k) => ({ value: k, label: `${FORMULA_KIND_LABELS[k]}s` })),
              ]}
            />
          </View>
        ) : undefined
      }
    >
      {body}
    </Screen>
  );
}

function FormulaRow({ formula: f, selected, onPress }: { formula: Formula; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <PressableScale
      static
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`${f.name}. ${f.purpose}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: selected ? colors.accentSoft : pressed ? colors.raised : 'transparent', borderColor: selected ? colors.hairlineStrong : 'transparent' },
      ]}
    >
      <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
        <View style={styles.rowHead}>
          {f.favourite ? <Star size={12} color={colors.accent} fill={colors.accent} strokeWidth={iconStroke} /> : null}
          <Text variant="bodyMedium" numberOfLines={1} style={{ flexShrink: 1 }}>
            {f.name}
          </Text>
          <Text variant="caption" tone="muted">
            {FORMULA_KIND_LABELS[f.kind]}
          </Text>
        </View>
        {f.purpose ? (
          <Text variant="small" tone="secondary" numberOfLines={1}>
            {f.purpose}
          </Text>
        ) : null}
      </View>
      {f.expression ? (
        <View style={styles.preview} pointerEvents="none">
          <RichText text={`$${f.expression}$`} size="small" />
        </View>
      ) : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  headActions: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap' },
  listPane: { marginHorizontal: -space[3] },
  listPad: { paddingLeft: space[3], paddingRight: space[3] + space[1] },
  split: { flex: 1, flexDirection: 'row', gap: space[5] },
  side: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', marginBottom: space[4] },
  sideEmpty: { padding: space[6], gap: space[2] },
  firstActions: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap', justifyContent: 'center' },
  toolbar: { gap: space[3], paddingBottom: space[3] },
  search: {
    maxWidth: 420,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    height: 40,
    paddingLeft: space[3],
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { flex: 1, height: 40, fontFamily: fontFamily.regular, fontSize: 15, paddingVertical: 0 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[4],
    minHeight: 56,
    paddingVertical: space[2],
    paddingHorizontal: space[3],
    marginHorizontal: -space[3],
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  preview: { maxWidth: '45%', alignItems: 'flex-end' },
});
