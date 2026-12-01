import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeftRight, ChevronLeft, FileText, NotebookPen, Sparkles, X } from 'lucide-react-native';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, CourseTab, IconButton, PressableScale, Text } from '@/components/ui';
import { db } from '@/database/client';
import { documentsRepo } from '@/database/repositories/documents';
import { notebooksRepo } from '@/database/repositories/notebooks';
import { tutorRepo } from '@/database/repositories/tutor';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { DocumentViewer } from '../documents/DocumentViewer';
import { NotebookEditor } from '../notebooks/NotebookEditor';
import { ChatPane } from '../tutor/ChatPane';
import { startConversation } from '../tutor/TutorScreen';

type PaneRef = { kind: 'notebook' | 'document' | 'tutor'; id: string } | null;

function parse(v: string | undefined): PaneRef {
  if (!v) return null;
  const [kind, id] = v.split(':');
  if ((kind === 'notebook' || kind === 'document' || kind === 'tutor') && id) return { kind, id };
  return null;
}

/**
 * Two panes side by side: typically a lecture PDF on one side and a notebook
 * or the AI tutor on the other. The divider can be dragged.
 */
export function SplitScreen() {
  const params = useLocalSearchParams<{ left?: string; right?: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useLayout();
  const [left, setLeft] = useState<PaneRef>(parse(params.left));
  const [right, setRight] = useState<PaneRef>(parse(params.right));
  const [ratio, setRatio] = useState(0.5);
  const [dragStart, setDragStart] = useState(0.5);

  const divider = Gesture.Pan()
    .runOnJS(true)
    .onBegin(() => setDragStart(ratio))
    .onUpdate((e) => setRatio(Math.min(0.75, Math.max(0.25, dragStart + e.translationX / width))));

  return (
    <View style={{ flex: 1, backgroundColor: colors.chrome, paddingTop: insets.top }}>
      <View style={[styles.top, { borderBottomColor: colors.hairline, backgroundColor: colors.background }]}>
        <IconButton icon={ChevronLeft} label="Close split view" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <Text variant="title" style={{ flex: 1 }}>
          Split view
        </Text>
        <IconButton
          icon={ArrowLeftRight}
          label="Swap sides"
          onPress={() => {
            setLeft(right);
            setRight(left);
          }}
        />
      </View>
      <View style={styles.panes}>
        <View style={{ flex: ratio }}>
          <Pane pane={left} onPick={setLeft} />
        </View>
        <GestureDetector gesture={divider}>
          <View style={[styles.divider, { backgroundColor: colors.background, borderColor: colors.hairline }]} accessibilityLabel="Resize panes" accessibilityRole="adjustable">
            <View style={[styles.grip, { backgroundColor: colors.hairlineStrong }]} />
          </View>
        </GestureDetector>
        <View style={{ flex: 1 - ratio }}>
          <Pane pane={right} onPick={setRight} />
        </View>
      </View>
    </View>
  );
}

function Pane({ pane, onPick }: { pane: PaneRef; onPick: (p: PaneRef) => void }) {
  const { colors } = useTheme();
  if (!pane) return <Picker onPick={onPick} />;
  if (pane.kind === 'tutor') {
    return <TutorPane conversationId={pane.id} onClose={() => onPick(null)} />;
  }
  return (
    <View style={{ flex: 1 }}>
      {pane.kind === 'notebook' ? <NotebookEditor notebookId={pane.id} embedded /> : <DocumentViewer documentId={pane.id} embedded />}
      <View style={styles.close}>
        <IconButton icon={X} label="Close this pane" onPress={() => onPick(null)} style={{ backgroundColor: colors.surface }} />
      </View>
    </View>
  );
}

type RowProps = { title: string; color: string | null; kind: 'notebook' | 'document' | 'tutor'; id: string; onPick: (p: PaneRef) => void };

function PickRow({ title, color, kind, id, onPick }: RowProps) {
  const { colors } = useTheme();
  const Icon = kind === 'notebook' ? NotebookPen : kind === 'tutor' ? Sparkles : FileText;
  return (
    <PressableScale
      static
      accessibilityRole="button"
      accessibilityLabel={`Open ${title}`}
      onPress={() => onPick({ kind, id })}
      style={({ pressed }) => [styles.pickRow, { backgroundColor: pressed ? colors.raised : 'transparent' }]}
    >
      {color ? <CourseTab color={color} height={28} /> : <View style={{ width: 3 }} />}
      <Icon size={18} color={colors.textMuted} strokeWidth={1.75} />
      <Text variant="body" numberOfLines={1} style={{ flex: 1 }}>
        {title}
      </Text>
    </PressableScale>
  );
}

function Picker({ onPick }: { onPick: (p: PaneRef) => void }) {
  const { colors } = useTheme();
  const notebooks = useQuery(() => notebooksRepo.list(db()), ['notebooks']);
  const documents = useQuery(() => documentsRepo.list(db()), ['documents']);
  const conversations = useQuery(() => tutorRepo.list(db(), { limit: 6 }), ['conversations']);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: space[5], gap: space[1] }}>
      <Text variant="title" style={{ marginBottom: space[2] }}>
        Open in this pane
      </Text>
      <Text variant="label" tone="muted" style={styles.group}>
        Documents
      </Text>
      {documents.data?.length ? documents.data.map((d) => <PickRow onPick={onPick} key={d.id} title={d.title} color={d.courseColor} kind="document" id={d.id} />) : <Text variant="small" tone="muted">No documents yet</Text>}
      <Text variant="label" tone="muted" style={styles.group}>
        Notebooks
      </Text>
      {notebooks.data?.length ? notebooks.data.map((n) => <PickRow onPick={onPick} key={n.id} title={n.title} color={n.courseColor} kind="notebook" id={n.id} />) : <Text variant="small" tone="muted">No notebooks yet</Text>}
      <Text variant="label" tone="muted" style={styles.group}>
        AI Tutor
      </Text>
      <PickRow onPick={onPick} title="New conversation" color={null} kind="tutor" id="new" />
      {conversations.data?.map((c) => <PickRow onPick={onPick} key={c.id} title={c.title} color={c.courseColor} kind="tutor" id={c.id} />)}
    </ScrollView>
  );
}

/** The tutor inside a split-view pane; "new" starts a conversation on first open. */
function TutorPane({ conversationId, onClose }: { conversationId: string; onClose: () => void }) {
  const { colors } = useTheme();
  const [id, setId] = useState<string | null>(conversationId === 'new' ? null : conversationId);
  const [creating, setCreating] = useState(false);
  const { data: conversation, loading } = useQuery(() => (id ? tutorRepo.get(db(), id) : Promise.resolve(null)), ['conversations'], [id]);
  const closeButton = <IconButton icon={X} label="Close this pane" onPress={onClose} />;
  if (!id) {
    return (
      <View style={[styles.tutorEmpty, { backgroundColor: colors.background }]}>
        <Sparkles size={22} color={colors.textMuted} strokeWidth={1.75} />
        <Text variant="body" tone="secondary" align="center">
          Ask the tutor while you read. Attach the pages you are looking at so answers can cite them.
        </Text>
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          <Button label="Close" variant="ghost" onPress={onClose} />
          <Button
            label="Start conversation"
            variant="primary"
            loading={creating}
            onPress={async () => {
              setCreating(true);
              try {
                setId(await startConversation(null));
              } catch (e) {
                showError(e);
              } finally {
                setCreating(false);
              }
            }}
          />
        </View>
      </View>
    );
  }
  if (!conversation) {
    return loading ? <View style={{ flex: 1, backgroundColor: colors.background }} /> : <Picker onPick={(p) => (p?.kind === 'tutor' ? setId(p.id === 'new' ? null : p.id) : onClose())} />;
  }
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ChatPane conversation={conversation} onDeleted={onClose} accessory={closeButton} />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[3], paddingBottom: space[2], borderBottomWidth: StyleSheet.hairlineWidth },
  panes: { flex: 1, flexDirection: 'row' },
  divider: { width: 14, alignItems: 'center', justifyContent: 'center', borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth },
  grip: { width: 4, height: 44, borderRadius: 2 },
  close: { position: 'absolute', bottom: space[4], left: space[4] },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 48, paddingHorizontal: space[2], borderRadius: radius.md },
  group: { marginTop: space[4], marginBottom: space[1] },
  tutorEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space[4], padding: space[8] },
});
