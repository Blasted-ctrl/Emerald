import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeftRight,
  BookmarkPlus,
  ChevronLeft,
  Columns2,
  FileText,
  NotebookPen,
  Pencil,
  Sparkles,
  X,
} from 'lucide-react-native';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, CourseTab, IconButton, PressableScale, Text } from '@/components/ui';
import { db } from '@/database/client';
import { documentsRepo } from '@/database/repositories/documents';
import { notebooksRepo } from '@/database/repositories/notebooks';
import { tutorRepo } from '@/database/repositories/tutor';
import {
  parsePane,
  workspacesRepo,
  type PaneRef as SavedPane,
  type Workspace,
} from '@/database/repositories/workspaces';
import { TOOL_INFO } from '@/features/workspaces/templates';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { DocumentViewer } from '../documents/DocumentViewer';
import { NotebookEditor } from '../notebooks/NotebookEditor';
import { ChatPane } from '../tutor/ChatPane';
import { startConversation } from '../tutor/TutorScreen';

type PaneRef = SavedPane | null;

/**
 * Two panes side by side: typically a lecture PDF on one side and a notebook
 * or the AI tutor on the other. The divider can be dragged.
 */
export function SplitScreen() {
  const params = useLocalSearchParams<{ left?: string; right?: string; workspace?: string }>();
  const { colors } = useTheme();
  const ws = useQuery(
    async () => {
      if (!params.workspace) return null;
      const w = await workspacesRepo.get(db(), params.workspace);
      if (w) await workspacesRepo.markOpened(db(), w.id);
      return w;
    },
    [],
    [params.workspace],
  );
  if (params.workspace) {
    if (ws.loading) return <View style={{ flex: 1, backgroundColor: colors.chrome }} />;
    if (ws.data)
      return (
        <SplitView
          key={ws.data.id}
          workspace={ws.data}
          initialLeft={ws.data.left}
          initialRight={ws.data.right}
          initialRatio={ws.data.ratio}
        />
      );
  }
  return (
    <SplitView
      workspace={null}
      initialLeft={parsePane(params.left)}
      initialRight={parsePane(params.right)}
      initialRatio={0.5}
    />
  );
}

function SplitView({
  workspace,
  initialLeft,
  initialRight,
  initialRatio,
}: {
  workspace: Workspace | null;
  initialLeft: PaneRef;
  initialRight: PaneRef;
  initialRatio: number;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useLayout();
  const [left, setLeftState] = useState<PaneRef>(initialLeft);
  const [right, setRightState] = useState<PaneRef>(initialRight);
  const [ratio, setRatio] = useState(initialRatio);
  const [dragStart, setDragStart] = useState(initialRatio);

  // A saved workspace keeps its layout as it changes.
  const persist = (layout: { left: PaneRef; right: PaneRef; ratio: number }) => {
    if (!workspace) return;
    mutate(['workspaces'], () => workspacesRepo.saveLayout(db(), workspace.id, layout)).catch((e) =>
      showError(e, 'The workspace layout could not be saved'),
    );
  };
  const setLeft = (p: PaneRef) => {
    setLeftState(p);
    persist({ left: p, right, ratio });
  };
  const setRight = (p: PaneRef) => {
    setRightState(p);
    persist({ left, right: p, ratio });
  };

  const dragTo = (dx: number) => Math.min(0.75, Math.max(0.25, dragStart + dx / width));
  const divider = Gesture.Pan()
    .runOnJS(true)
    .onBegin(() => setDragStart(ratio))
    .onUpdate((e) => setRatio(dragTo(e.translationX)))
    .onEnd((e) => persist({ left, right, ratio: dragTo(e.translationX) }));

  return (
    <View style={{ flex: 1, backgroundColor: colors.chrome, paddingTop: insets.top }}>
      <View
        style={[
          styles.top,
          { borderBottomColor: colors.hairline, backgroundColor: colors.background },
        ]}
      >
        <IconButton
          icon={ChevronLeft}
          label="Close split view"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        />
        <Text variant="title" style={{ flex: 1 }} numberOfLines={1}>
          {workspace ? workspace.name : 'Split view'}
        </Text>
        {workspace?.tools.map((t) => (
          <IconButton
            key={t}
            icon={TOOL_INFO[t].icon}
            label={TOOL_INFO[t].label}
            onPress={() => router.push(TOOL_INFO[t].href)}
          />
        ))}
        <IconButton
          icon={ArrowLeftRight}
          label="Swap sides"
          onPress={() => {
            setLeftState(right);
            setRightState(left);
            persist({ left: right, right: left, ratio });
          }}
        />
        {workspace ? (
          <IconButton
            icon={Pencil}
            label="Edit workspace"
            onPress={() =>
              router.push({ pathname: '/workspace-form', params: { id: workspace.id } })
            }
          />
        ) : (
          <IconButton
            icon={BookmarkPlus}
            label="Save as a workspace"
            onPress={() =>
              router.push({
                pathname: '/workspace-form',
                params: {
                  ...(left ? { left: `${left.kind}:${left.id}` } : {}),
                  ...(right ? { right: `${right.kind}:${right.id}` } : {}),
                  ratio: String(ratio),
                },
              })
            }
          />
        )}
      </View>
      <View style={styles.panes}>
        <View style={{ flex: ratio }}>
          <Pane pane={left} onPick={setLeft} />
        </View>
        <GestureDetector gesture={divider}>
          <View
            style={[
              styles.divider,
              { backgroundColor: colors.background, borderColor: colors.hairline },
            ]}
            accessibilityLabel="Resize panes"
            accessibilityRole="adjustable"
          >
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
    return (
      <TutorPane
        conversationId={pane.id}
        onClose={() => onPick(null)}
        onCreated={(id) => onPick({ kind: 'tutor', id })}
      />
    );
  }
  return (
    <View style={{ flex: 1 }}>
      {pane.kind === 'notebook' ? (
        <NotebookEditor notebookId={pane.id} embedded />
      ) : (
        <DocumentViewer documentId={pane.id} embedded />
      )}
      <View style={styles.close}>
        <IconButton
          icon={X}
          label="Close this pane"
          onPress={() => onPick(null)}
          style={{ backgroundColor: colors.surface }}
        />
      </View>
    </View>
  );
}

type RowProps = {
  title: string;
  color: string | null;
  kind: 'notebook' | 'document' | 'tutor';
  id: string;
  onPick: (p: PaneRef) => void;
};

function PickRow({ title, color, kind, id, onPick }: RowProps) {
  const { colors } = useTheme();
  const Icon = kind === 'notebook' ? NotebookPen : kind === 'tutor' ? Sparkles : FileText;
  return (
    <PressableScale
      static
      accessibilityRole="button"
      accessibilityLabel={`Open ${title}`}
      onPress={() => onPick({ kind, id })}
      style={({ pressed }) => [
        styles.pickRow,
        { backgroundColor: pressed ? colors.raised : 'transparent' },
      ]}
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
  const saved = useQuery(() => workspacesRepo.list(db()), ['workspaces']);
  const router = useRouter();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: space[5], gap: space[1] }}
    >
      <Text variant="title" style={{ marginBottom: space[2] }}>
        Open in this pane
      </Text>
      {saved.data?.length ? (
        <>
          <Text variant="label" tone="muted" style={styles.group}>
            Saved workspaces
          </Text>
          {saved.data.slice(0, 4).map((w) => (
            <PressableScale
              key={w.id}
              static
              accessibilityRole="button"
              accessibilityLabel={`Switch to the workspace ${w.name}`}
              onPress={() => router.replace({ pathname: '/split', params: { workspace: w.id } })}
              style={({ pressed }) => [
                styles.pickRow,
                { backgroundColor: pressed ? colors.raised : 'transparent' },
              ]}
            >
              <View style={{ width: 3 }} />
              <Columns2 size={18} color={colors.textMuted} strokeWidth={1.75} />
              <Text variant="body" numberOfLines={1} style={{ flex: 1 }}>
                {w.name}
              </Text>
            </PressableScale>
          ))}
        </>
      ) : null}
      <Text variant="label" tone="muted" style={styles.group}>
        Documents
      </Text>
      {documents.data?.length ? (
        documents.data.map((d) => (
          <PickRow
            onPick={onPick}
            key={d.id}
            title={d.title}
            color={d.courseColor}
            kind="document"
            id={d.id}
          />
        ))
      ) : (
        <Text variant="small" tone="muted">
          No documents yet
        </Text>
      )}
      <Text variant="label" tone="muted" style={styles.group}>
        Notebooks
      </Text>
      {notebooks.data?.length ? (
        notebooks.data.map((n) => (
          <PickRow
            onPick={onPick}
            key={n.id}
            title={n.title}
            color={n.courseColor}
            kind="notebook"
            id={n.id}
          />
        ))
      ) : (
        <Text variant="small" tone="muted">
          No notebooks yet
        </Text>
      )}
      <Text variant="label" tone="muted" style={styles.group}>
        AI Tutor
      </Text>
      <PickRow onPick={onPick} title="New conversation" color={null} kind="tutor" id="new" />
      {conversations.data?.map((c) => (
        <PickRow
          onPick={onPick}
          key={c.id}
          title={c.title}
          color={c.courseColor}
          kind="tutor"
          id={c.id}
        />
      ))}
    </ScrollView>
  );
}

/** The tutor inside a split-view pane; "new" starts a conversation on first open. */
function TutorPane({
  conversationId,
  onClose,
  onCreated,
}: {
  conversationId: string;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { colors } = useTheme();
  const [id, setId] = useState<string | null>(conversationId === 'new' ? null : conversationId);
  const [creating, setCreating] = useState(false);
  const { data: conversation, loading } = useQuery(
    () => (id ? tutorRepo.get(db(), id) : Promise.resolve(null)),
    ['conversations'],
    [id],
  );
  const closeButton = <IconButton icon={X} label="Close this pane" onPress={onClose} />;
  if (!id) {
    return (
      <View style={[styles.tutorEmpty, { backgroundColor: colors.background }]}>
        <Sparkles size={22} color={colors.textMuted} strokeWidth={1.75} />
        <Text variant="body" tone="secondary" align="center">
          Ask the tutor while you read. Attach the pages you are looking at so answers can cite
          them.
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
                const created = await startConversation(null);
                setId(created);
                onCreated(created);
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
    return loading ? (
      <View style={{ flex: 1, backgroundColor: colors.background }} />
    ) : (
      <Picker
        onPick={(p) => (p?.kind === 'tutor' ? setId(p.id === 'new' ? null : p.id) : onClose())}
      />
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ChatPane conversation={conversation} onDeleted={onClose} accessory={closeButton} />
    </View>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[3],
    paddingBottom: space[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  panes: { flex: 1, flexDirection: 'row' },
  divider: {
    width: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  grip: { width: 4, height: 44, borderRadius: 2 },
  close: { position: 'absolute', bottom: space[4], left: space[4] },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 48,
    paddingHorizontal: space[2],
    borderRadius: radius.md,
  },
  group: { marginTop: space[4], marginBottom: space[1] },
  tutorEmpty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[4],
    padding: space[8],
  },
});
