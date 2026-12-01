import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeftRight, ChevronLeft, FileText, NotebookPen, X } from 'lucide-react-native';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CourseTab, IconButton, PressableScale, Text } from '@/components/ui';
import { db } from '@/database/client';
import { documentsRepo } from '@/database/repositories/documents';
import { notebooksRepo } from '@/database/repositories/notebooks';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { DocumentViewer } from '../documents/DocumentViewer';
import { NotebookEditor } from '../notebooks/NotebookEditor';

type PaneRef = { kind: 'notebook' | 'document'; id: string } | null;

function parse(v: string | undefined): PaneRef {
  if (!v) return null;
  const [kind, id] = v.split(':');
  if ((kind === 'notebook' || kind === 'document') && id) return { kind, id };
  return null;
}

/**
 * Two panes side by side: typically a lecture PDF on one side and a notebook
 * on the other. The divider can be dragged. The AI tutor joins as a pane
 * option in Phase 3.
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
  return (
    <View style={{ flex: 1 }}>
      {pane.kind === 'notebook' ? <NotebookEditor notebookId={pane.id} embedded /> : <DocumentViewer documentId={pane.id} embedded />}
      <View style={styles.close}>
        <IconButton icon={X} label="Close this pane" onPress={() => onPick(null)} style={{ backgroundColor: colors.surface }} />
      </View>
    </View>
  );
}

function Picker({ onPick }: { onPick: (p: PaneRef) => void }) {
  const { colors } = useTheme();
  const notebooks = useQuery(() => notebooksRepo.list(db()), ['notebooks']);
  const documents = useQuery(() => documentsRepo.list(db()), ['documents']);
  const Row = ({ title, color, kind, id }: { title: string; color: string | null; kind: 'notebook' | 'document'; id: string }) => {
    const Icon = kind === 'notebook' ? NotebookPen : FileText;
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
  };
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: space[5], gap: space[1] }}>
      <Text variant="title" style={{ marginBottom: space[2] }}>
        Open in this pane
      </Text>
      <Text variant="label" tone="muted" style={styles.group}>
        Documents
      </Text>
      {documents.data?.length ? documents.data.map((d) => <Row key={d.id} title={d.title} color={d.courseColor} kind="document" id={d.id} />) : <Text variant="small" tone="muted">No documents yet</Text>}
      <Text variant="label" tone="muted" style={styles.group}>
        Notebooks
      </Text>
      {notebooks.data?.length ? notebooks.data.map((n) => <Row key={n.id} title={n.title} color={n.courseColor} kind="notebook" id={n.id} />) : <Text variant="small" tone="muted">No notebooks yet</Text>}
    </ScrollView>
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
});
