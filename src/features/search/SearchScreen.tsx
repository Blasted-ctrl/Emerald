import { useRouter } from 'expo-router';
import {
  BookOpen,
  CalendarClock,
  FileText,
  Folder,
  Layers,
  ListTodo,
  MessageSquare,
  Network,
  NotebookPen,
  Search,
  Sigma,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CourseTab, IconButton, PressableScale, Text } from '@/components/ui';
import { db } from '@/database/client';
import { searchAll, type SearchKind, type SearchResult } from '@/database/repositories/search';
import { useLayout } from '@/hooks/useLayout';
import { useTheme } from '@/theme/ThemeProvider';
import { showError } from '@/stores/overlayStore';
import { closeModal } from '@/utils/navigation';

import { matchCommands, type Command } from './commands';
import { fontFamily, iconSize, iconStroke, radius, space } from '@/theme/tokens';

const KIND_META: Record<SearchKind, { label: string; icon: LucideIcon }> = {
  course: { label: 'Courses', icon: BookOpen },
  assignment: { label: 'Assignments', icon: ListTodo },
  exam: { label: 'Exams', icon: CalendarClock },
  folder: { label: 'Folders', icon: Folder },
  notebook: { label: 'Notebooks', icon: NotebookPen },
  document: { label: 'Documents', icon: FileText },
  flashcard: { label: 'Flashcards', icon: Layers },
  conversation: { label: 'Tutor conversations', icon: MessageSquare },
  concept: { label: 'Concepts', icon: Network },
  formula: { label: 'Formulas', icon: Sigma },
};

const ORDER: SearchKind[] = ['course', 'assignment', 'exam', 'folder', 'notebook', 'document', 'flashcard', 'conversation', 'concept', 'formula'];

export function SearchScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isTablet, height } = useLayout();
  const [query, setQuery] = useState('');
  // Results are stored with the query they answer; anything else is stale.
  const [answer, setAnswer] = useState<{ query: string; results: SearchResult[] }>({ query: '', results: [] });
  const q = query.trim();
  const results = answer.query === q ? answer.results : [];
  const searching = q.length >= 2 && answer.query !== q;

  useEffect(() => {
    if (q.length < 2) return;
    let cancelled = false;
    const t = setTimeout(() => {
      searchAll(db(), q)
        .catch(() => [] as SearchResult[])
        .then((r) => {
          if (!cancelled) setAnswer({ query: q, results: r });
        });
    }, 140);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  const open = (r: SearchResult) => {
    closeModal(router);
    requestAnimationFrame(() => {
      switch (r.kind) {
        case 'course':
          router.push(`/courses/${r.id}`);
          break;
        case 'assignment':
          router.push({ pathname: '/assignment-form', params: { id: r.id } });
          break;
        case 'exam':
          router.push({ pathname: '/exam-form', params: { id: r.id } });
          break;
        case 'folder':
          router.navigate({ pathname: '/notebooks', params: { folder: r.id } });
          break;
        case 'notebook':
          router.push(`/notebook/${r.id}`);
          break;
        case 'document':
          router.push(`/document/${r.id}`);
          break;
        case 'flashcard':
          router.navigate({ pathname: '/flashcards/card', params: { id: r.id } });
          break;
        case 'conversation':
          router.navigate({ pathname: '/tutor', params: { c: r.id } });
          break;
        case 'concept':
          router.navigate({ pathname: '/knowledge', params: { concept: r.id } });
          break;
        case 'formula':
          router.navigate({ pathname: '/formulas', params: { id: r.id } });
          break;
      }
    });
  };

  const commands = matchCommands(q);
  const runCommand = (c: Command) => {
    closeModal(router);
    requestAnimationFrame(() => {
      if (c.href) router.navigate(c.href as never);
      else Promise.resolve(c.run?.()).catch(showError);
    });
  };

  const actions = commands.length ? (
    <View style={{ marginBottom: space[3] }}>
      <Text variant="caption" tone="muted" style={styles.groupLabel}>
        Actions
      </Text>
      {commands.map((c) => (
        <PressableScale
          key={c.id}
          static
          accessibilityRole="button"
          accessibilityLabel={c.label}
          onPress={() => runCommand(c)}
          style={({ pressed }) => [styles.result, { backgroundColor: pressed ? colors.raised : 'transparent' }]}
        >
          <c.icon size={iconSize.sm} color={colors.textMuted} strokeWidth={iconStroke} />
          <Text variant="body" numberOfLines={1} style={{ flex: 1 }}>
            {c.label}
          </Text>
        </PressableScale>
      ))}
    </View>
  ) : null;

  const grouped = ORDER.map((k) => ({ kind: k, items: results.filter((r) => r.kind === k) })).filter((g) => g.items.length);

  const panel = (
    <View
      style={[
        styles.panel,
        { backgroundColor: colors.surface, borderColor: colors.hairlineStrong },
        isTablet ? { maxHeight: height * 0.7, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth } : { flex: 1, paddingTop: insets.top },
      ]}
    >
      <View style={[styles.inputRow, { borderBottomColor: colors.hairline }]}>
        <Search size={iconSize.md} color={colors.textMuted} strokeWidth={iconStroke} />
        <TextInput
          autoFocus
          value={query}
          onChangeText={setQuery}
          placeholder="Search or type a command"
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.primary}
          accessibilityLabel="Search"
          returnKeyType="search"
          style={[styles.input, { color: colors.text }]}
          onSubmitEditing={() => (results[0] ? open(results[0]) : commands[0] && q ? runCommand(commands[0]) : undefined)}
        />
        <IconButton icon={X} label="Close search" onPress={() => closeModal(router)} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.results}>
        {actions}
        {query.trim().length < 2 ? (
          <Text variant="small" tone="muted" style={styles.hint}>
            Type at least two characters. Searches course names and codes, professors, assignments, exams, notebook and document titles, flashcards, tutor conversations, concepts and formulas.
          </Text>
        ) : !searching && grouped.length === 0 ? (
          commands.length ? null : (
            <Text variant="small" tone="muted" style={styles.hint}>
              No matches for “{query.trim()}”
            </Text>
          )
        ) : (
          grouped.map((g) => {
            const Meta = KIND_META[g.kind];
            return (
              <View key={g.kind} style={{ marginBottom: space[3] }}>
                <Text variant="caption" tone="muted" style={styles.groupLabel}>
                  {Meta.label}
                </Text>
                {g.items.map((r) => (
                  <PressableScale
                    key={`${r.kind}-${r.id}`}
                    static
                    accessibilityRole="button"
                    accessibilityLabel={`${Meta.label.replace(/s$/, '')}: ${r.title}`}
                    onPress={() => open(r)}
                    style={({ pressed }) => [styles.result, { backgroundColor: pressed ? colors.raised : 'transparent' }]}
                  >
                    <Meta.icon size={iconSize.sm} color={colors.textMuted} strokeWidth={iconStroke} />
                    {r.courseColor ? <CourseTab color={r.courseColor} height={28} /> : null}
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text variant="body" numberOfLines={1}>
                        {r.title}
                      </Text>
                      {r.snippet || r.subtitle ? (
                        <Text variant="small" tone="secondary" numberOfLines={1}>
                          {r.snippet ?? r.subtitle}
                        </Text>
                      ) : null}
                    </View>
                  </PressableScale>
                ))}
              </View>
            );
          })
        )}
      </ScrollView>
    </View>
  );

  if (!isTablet) return panel;
  return (
    <Animated.View entering={FadeIn.duration(160)} style={[styles.scrim, { backgroundColor: colors.scrim }]}>
      <Pressable accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={() => closeModal(router)} accessibilityLabel="Close search" />
      <Animated.View entering={FadeInDown.duration(220)} style={styles.wrap}>
        {panel}
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, alignItems: 'center', paddingTop: '12%', paddingHorizontal: space[8] },
  wrap: { width: '100%', maxWidth: 680 },
  panel: { overflow: 'hidden' },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingLeft: space[5],
    paddingRight: space[2],
    minHeight: 60,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  input: { flex: 1, fontFamily: fontFamily.regular, fontSize: 17, minHeight: 48 },
  results: { padding: space[3] },
  hint: { padding: space[3] },
  groupLabel: { paddingHorizontal: space[3], paddingVertical: space[2] },
  result: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 52,
    paddingHorizontal: space[3],
    borderRadius: radius.md,
  },
});
