import { useLocalSearchParams, useRouter } from 'expo-router';
import { BookOpenText, ChevronLeft, Library, MessageSquare, Plus, Sparkles } from 'lucide-react-native';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Dot, EmptyState, IconButton, PressableScale, TabStrip, Text } from '@/components/ui';
import { db } from '@/database/client';
import { tutorRepo, type Conversation, type StudyGuide } from '@/database/repositories/tutor';
import { useLayout } from '@/hooks/useLayout';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import type { ID } from '@/types/models';

import { ChatPane } from './ChatPane';
import { modeInfo } from './prompts';

/** Starts a new conversation (optionally for a course) and returns its id. */
export async function startConversation(courseId: ID | null): Promise<ID> {
  return mutate(['conversations'], () => tutorRepo.create(db(), { courseId, mode: 'explain' }));
}

export function TutorScreen() {
  const { colors } = useTheme();
  // Conversations beside the chat only when there is room for both.
  const isTablet = useLayout().contentWidth >= 720;
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ c?: string; draft?: string }>();
  const selectedId = typeof params.c === 'string' ? params.c : null;
  const { data: conversation, loading } = useQuery(
    () => (selectedId ? tutorRepo.get(db(), selectedId) : Promise.resolve(null)),
    ['conversations'],
    [selectedId],
  );

  const select = (id: ID | null) => router.setParams({ c: id ?? '' });
  const create = async () => {
    try {
      select(await startConversation(conversation?.courseId ?? null));
    } catch (e) {
      showError(e);
    }
  };

  const showList = isTablet || !selectedId;
  const showChat = isTablet || !!selectedId;

  return (
    <View style={[styles.root, { paddingTop: insets.top, backgroundColor: colors.background }]}>
      {showList ? (
        <View style={[styles.sidebar, isTablet ? { borderRightColor: colors.hairline, borderRightWidth: StyleSheet.hairlineWidth } : styles.fill]}>
          <Sidebar selectedId={selectedId} onSelect={select} onCreate={create} />
        </View>
      ) : null}
      {showChat ? (
        <View style={styles.fill}>
          {!isTablet ? (
            <View style={styles.backRow}>
              <IconButton icon={ChevronLeft} label="All conversations" onPress={() => select(null)} />
            </View>
          ) : null}
          {conversation ? (
            <ChatPane key={conversation.id} conversation={conversation} initialDraft={typeof params.draft === 'string' ? params.draft : undefined} onDeleted={() => select(null)} />
          ) : !loading || !selectedId ? (
            <View style={styles.center}>
              <EmptyState
                icon={Sparkles}
                title={selectedId ? 'Conversation not found' : 'Ask about anything you are studying'}
                body="Pick a mode such as Explain, Guided learning or Quiz me, attach the PDF or notebook pages to use, and the tutor answers from your material with page references."
                action={<Button label="New conversation" icon={Plus} variant="primary" onPress={create} />}
              />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

type SidebarTab = 'chats' | 'guides';

function Sidebar({ selectedId, onSelect, onCreate }: { selectedId: ID | null; onSelect: (id: ID) => void; onCreate: () => void }) {
  const router = useRouter();
  const [tab, setTab] = useState<SidebarTab>('chats');
  const { data: conversations } = useQuery(() => tutorRepo.list(db()), ['conversations']);
  const { data: guides } = useQuery(() => tutorRepo.listGuides(db()), ['conversations']);
  return (
    <View style={styles.fill}>
      <View style={styles.sidebarHead}>
        <Text variant="heading" style={{ flex: 1 }}>
          AI Tutor
        </Text>
        <Button label="Studio" icon={Library} size="sm" onPress={() => router.push('/tutor/studio')} accessibilityHint="Guides, formula sheets, audio lessons and projects" />
        <Button label="New" icon={Plus} size="sm" variant="primary" onPress={onCreate} />
      </View>
      <TabStrip
        tabs={[
          { value: 'chats', label: 'Conversations', count: conversations?.length || undefined },
          { value: 'guides', label: 'Study guides', count: guides?.length || undefined },
        ]}
        value={tab}
        onChange={setTab}
      />
      <ScrollView contentContainerStyle={styles.list}>
        {tab === 'chats' ? (
          conversations?.length ? (
            conversations.map((c) => <ConversationRow key={c.id} conversation={c} selected={c.id === selectedId} onPress={() => onSelect(c.id)} />)
          ) : conversations ? (
            <Text variant="small" tone="muted" style={styles.emptyNote}>
              No conversations yet.
            </Text>
          ) : null
        ) : guides?.length ? (
          guides.map((g) => <GuideRow key={g.id} guide={g} />)
        ) : guides ? (
          <Text variant="small" tone="muted" style={styles.emptyNote}>
            Use the Study guide mode, or save any answer as a guide. The Studio makes guides, formula sheets, audio lessons and more.
          </Text>
        ) : null}
      </ScrollView>
    </View>
  );
}

function relative(ts: number, now: number): string {
  const d = Math.max(0, now - ts);
  if (d < 60_000) return 'now';
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h`;
  if (d < 7 * 86_400_000) return `${Math.floor(d / 86_400_000)}d`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function ConversationRow({ conversation: c, selected, onPress }: { conversation: Conversation; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const now = useNow(60_000);
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.row, { backgroundColor: selected ? colors.raised : 'transparent', borderColor: selected ? colors.hairline : 'transparent' }]}
    >
      <MessageSquare size={16} color={colors.textMuted} strokeWidth={1.75} style={{ marginTop: 2 }} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="label" numberOfLines={1}>
          {c.title}
        </Text>
        <View style={styles.meta}>
          {c.courseColor ? <Dot color={c.courseColor} size={6} /> : null}
          <Text variant="caption" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
            {[c.courseName, modeInfo(c.mode).label].filter(Boolean).join(' · ')}
          </Text>
          <Text variant="caption" tone="muted" tabular>
            {relative(c.updatedAt, now)}
          </Text>
        </View>
      </View>
    </PressableScale>
  );
}

function GuideRow({ guide }: { guide: StudyGuide }) {
  const { colors } = useTheme();
  const router = useRouter();
  return (
    <PressableScale accessibilityRole="button" onPress={() => router.push(`/tutor/guide/${guide.id}`)} style={[styles.row, { borderColor: 'transparent' }]}>
      <BookOpenText size={16} color={colors.textMuted} strokeWidth={1.75} style={{ marginTop: 2 }} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="label" numberOfLines={2}>
          {guide.title}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {new Date(guide.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
          {guide.sources.length ? ` · ${guide.sources.join(', ')}` : ''}
        </Text>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row' },
  fill: { flex: 1 },
  sidebar: { width: 288 },
  sidebarHead: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[4], paddingTop: space[4], paddingBottom: space[2] },
  list: { padding: space[2], gap: 2 },
  row: { flexDirection: 'row', gap: space[3], paddingHorizontal: space[3], paddingVertical: space[2] + 2, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, minHeight: 52 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  emptyNote: { padding: space[3] },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[8] },
  backRow: { paddingHorizontal: space[2] },
});
