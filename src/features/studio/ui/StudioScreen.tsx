import { useRouter } from 'expo-router';
import { BookOpenText, Plus, Search, Settings, Sparkles } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Button, CourseTab, EmptyState, PressableScale, Screen, Text } from '@/components/ui';
import { db } from '@/database/client';
import { studioRepo, type StudioSummary } from '@/database/repositories/studio';
import { tutorRepo, type StudyGuide } from '@/database/repositories/tutor';
import { useQuery } from '@/hooks/useQuery';
import { useAiConfigured } from '@/services/ai/connection';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, iconStroke, radius, space } from '@/theme/tokens';

import { kindInfo, KINDS, STUDIO_GROUPS, type StudioGroup } from '../kinds';
import { Chip, KIND_ICONS } from './parts';

type Filter = 'all' | StudioGroup | 'tutor_guides';

const date = (ts: number) => new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/**
 * The Studio: everything generated from the learner's material, saved on the
 * device. Everything here opens without the AI server; only making or
 * regenerating needs it.
 */
export function StudioScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const configured = useAiConfigured();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const { data: items } = useQuery(() => studioRepo.list(db(), { query }), ['studio'], [query]);
  const { data: guides } = useQuery(() => tutorRepo.listGuides(db()), ['conversations']);

  const q = query.trim().toLowerCase();
  const tutorGuides = (guides ?? []).filter((g) => !q || g.title.toLowerCase().includes(q) || g.content.toLowerCase().includes(q));
  const shown = (items ?? []).filter((it) => filter === 'all' || kindInfo(it.kind).group === filter);
  const empty = items && !items.length && !q && !(guides ?? []).length;

  return (
    <Screen
      title="Studio"
      subtitle="Guides, sheets, audio lessons and projects made from your material, saved on this device."
      back
      actions={<Button label="New" icon={Plus} variant="primary" onPress={() => router.push('/tutor/studio/new')} />}
    >
      <View style={styles.page}>
        {!configured ? (
          <View style={[styles.notice, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
            <Settings size={16} color={colors.textSecondary} strokeWidth={iconStroke} style={{ marginTop: 2 }} />
            <Text variant="small" tone="secondary" style={{ flex: 1 }}>
              Making new items needs your Emerald AI server (address and access token in Settings). Everything already saved here opens, plays and keeps your progress without it.
            </Text>
            <Button label="Settings" size="sm" onPress={() => router.push('/settings')} />
          </View>
        ) : null}

        {empty ? (
          <View style={{ gap: space[4] }}>
            <EmptyState
              icon={Sparkles}
              title="Nothing made yet"
              body="Pick what to make, attach PDF or notebook pages, and Emerald writes it with page references. Each item is cached with its inputs, so asking again opens the saved one."
            />
            {STUDIO_GROUPS.map((g) => (
              <View key={g.id} style={{ gap: space[2] }}>
                <Text variant="label" tone="secondary">
                  {g.label}
                </Text>
                <View style={styles.chips}>
                  {KINDS.filter((k) => k.group === g.id).map((k) => (
                    <Chip key={k.kind} label={k.label} icon={KIND_ICONS[k.kind]} onPress={() => router.push({ pathname: '/tutor/studio/new', params: { kind: k.kind } })} />
                  ))}
                </View>
              </View>
            ))}
          </View>
        ) : (
          <>
            <View style={[styles.search, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
              <Search size={16} color={colors.textMuted} strokeWidth={iconStroke} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search titles and contents"
                placeholderTextColor={colors.textMuted}
                accessibilityLabel="Search the Studio"
                style={[styles.searchInput, { color: colors.text }]}
              />
            </View>
            <View style={styles.chips}>
              <Chip label="All" selected={filter === 'all'} onPress={() => setFilter('all')} />
              {STUDIO_GROUPS.map((g) => (
                <Chip key={g.id} label={g.label} selected={filter === g.id} onPress={() => setFilter(g.id)} />
              ))}
              {(guides ?? []).length ? <Chip label={`Tutor guides · ${guides!.length}`} selected={filter === 'tutor_guides'} onPress={() => setFilter('tutor_guides')} /> : null}
            </View>
            <View style={{ gap: 2 }}>
              {filter === 'tutor_guides' ? (
                tutorGuides.length ? (
                  tutorGuides.map((g) => <TutorGuideRow key={g.id} guide={g} />)
                ) : (
                  <Text variant="small" tone="muted" style={styles.note}>
                    No tutor guide matches.
                  </Text>
                )
              ) : shown.length ? (
                shown.map((it) => <Row key={it.id} item={it} />)
              ) : items ? (
                <Text variant="small" tone="muted" style={styles.note}>
                  {q ? `Nothing matches “${query.trim()}”.` : 'Nothing of this kind yet.'}
                </Text>
              ) : null}
            </View>
          </>
        )}
      </View>
    </Screen>
  );
}

function Row({ item }: { item: StudioSummary }) {
  const router = useRouter();
  const { colors } = useTheme();
  const info = kindInfo(item.kind);
  const Icon = KIND_ICONS[item.kind];
  return (
    <PressableScale accessibilityRole="button" onPress={() => router.push({ pathname: '/tutor/studio/[id]', params: { id: item.id } })} style={styles.row}>
      {item.courseColor ? <CourseTab color={item.courseColor} height={36} /> : null}
      <Icon size={18} color={colors.textSecondary} strokeWidth={iconStroke} style={{ marginTop: 2 }} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="label" numberOfLines={2}>
          {item.title}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {[info.label, item.courseName, date(item.updatedAt)].filter(Boolean).join(' · ')}
        </Text>
      </View>
    </PressableScale>
  );
}

function TutorGuideRow({ guide }: { guide: StudyGuide }) {
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <PressableScale accessibilityRole="button" onPress={() => router.push(`/tutor/guide/${guide.id}`)} style={styles.row}>
      <BookOpenText size={18} color={colors.textSecondary} strokeWidth={iconStroke} style={{ marginTop: 2 }} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="label" numberOfLines={2}>
          {guide.title}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          Saved from the tutor · {date(guide.createdAt)}
          {guide.sources.length ? ` · ${guide.sources.join(', ')}` : ''}
        </Text>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  page: { maxWidth: 920, width: '100%', alignSelf: 'flex-start', gap: space[4] },
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3], borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[3] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  search: { flexDirection: 'row', alignItems: 'center', gap: space[2], borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, paddingHorizontal: space[3], minHeight: 44 },
  searchInput: { flex: 1, fontFamily: fontFamily.regular, fontSize: 15, paddingVertical: space[2] },
  row: { flexDirection: 'row', gap: space[3], alignItems: 'flex-start', paddingHorizontal: space[3], paddingVertical: space[3], borderRadius: radius.md, minHeight: 56 },
  note: { padding: space[3] },
});
