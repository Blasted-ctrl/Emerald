import { useRouter } from 'expo-router';
import {
  Columns2,
  FileText,
  NotebookPen,
  Pencil,
  Plus,
  Sparkles,
  type LucideIcon,
} from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import {
  Button,
  Card,
  CourseTab,
  EmptyState,
  IconButton,
  PressableScale,
  Screen,
  Text,
} from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import { workspacesRepo, type PaneKind, type Workspace } from '@/database/repositories/workspaces';
import { useQuery } from '@/hooks/useQuery';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, space } from '@/theme/tokens';
import { format } from '@/utils/date';

import { TEMPLATES, TOOL_INFO } from './templates';

const PANE_ICONS: Record<PaneKind, LucideIcon> = {
  notebook: NotebookPen,
  document: FileText,
  tutor: Sparkles,
};

type Row = {
  workspace: Workspace;
  left: string | null;
  right: string | null;
  course: { name: string; color: string } | null;
};

async function load(): Promise<Row[]> {
  const [list, courses] = await Promise.all([workspacesRepo.list(db()), coursesRepo.list(db())]);
  const byId = new Map(courses.map((c) => [c.id, c]));
  return Promise.all(
    list.map(async (w) => {
      const [left, right] = await Promise.all([
        workspacesRepo.paneTitle(db(), w.left),
        workspacesRepo.paneTitle(db(), w.right),
      ]);
      const c = w.courseId ? byId.get(w.courseId) : undefined;
      return { workspace: w, left, right, course: c ? { name: c.name, color: c.color } : null };
    }),
  );
}

/** Saved split-view layouts for the kinds of work a student comes back to. */
export function WorkspacesScreen() {
  const router = useRouter();
  const { data } = useQuery(load, [
    'workspaces',
    'notebooks',
    'documents',
    'courses',
    'conversations',
  ]);

  return (
    <Screen
      back
      title="Workspaces"
      subtitle="Two panes, their proportions and the tools you reach for, saved for each kind of work."
      actions={
        <Button
          label="New workspace"
          icon={Plus}
          variant="primary"
          onPress={() => router.push('/workspace-form')}
        />
      }
    >
      <View style={styles.page}>
        {data && !data.length ? (
          <EmptyState
            icon={Columns2}
            title="No workspaces yet"
            body="Pick a template such as Lecture or Maths, choose what goes on each side, and it opens the same way next time. Any split view can also be saved from its top bar."
            action={
              <Button
                label="New workspace"
                icon={Plus}
                variant="primary"
                onPress={() => router.push('/workspace-form')}
              />
            }
          />
        ) : null}
        {data?.map((r) => (
          <WorkspaceCard key={r.workspace.id} row={r} />
        ))}
      </View>
    </Screen>
  );
}

function WorkspaceCard({ row: { workspace: w, left, right, course } }: { row: Row }) {
  const router = useRouter();
  const { colors } = useTheme();
  const t = TEMPLATES[w.template];
  const meta = [
    t.label,
    course?.name,
    w.lastOpenedAt ? `opened ${format.shortDate(w.lastOpenedAt)}` : 'not opened yet',
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`Open ${w.name}`}
          onPress={() => router.push({ pathname: '/split', params: { workspace: w.id } })}
          style={styles.title}
        >
          {course ? <CourseTab color={course.color} height={40} /> : null}
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="title" numberOfLines={1}>
              {w.name}
            </Text>
            <Text variant="small" tone="secondary" numberOfLines={1}>
              {meta}
            </Text>
          </View>
        </PressableScale>
        <IconButton
          icon={Pencil}
          label={`Edit ${w.name}`}
          onPress={() => router.push({ pathname: '/workspace-form', params: { id: w.id } })}
        />
        <Button
          label="Open"
          size="sm"
          onPress={() => router.push({ pathname: '/split', params: { workspace: w.id } })}
        />
      </View>
      <LayoutPreview workspace={w} left={left} right={right} />
      {w.tools.length ? (
        <View style={styles.tools}>
          {w.tools.map((tool) => {
            const Icon = TOOL_INFO[tool].icon;
            return (
              <View key={tool} style={styles.tool}>
                <Icon size={iconSize.sm} color={colors.textMuted} strokeWidth={iconStroke} />
                <Text variant="caption" tone="muted">
                  {TOOL_INFO[tool].label}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}
    </Card>
  );
}

/** The two panes drawn at their saved proportions. */
function LayoutPreview({
  workspace: w,
  left,
  right,
}: {
  workspace: Workspace;
  left: string | null;
  right: string | null;
}) {
  const { colors } = useTheme();
  const t = TEMPLATES[w.template];
  const side = (ref: Workspace['left'], title: string | null, fallback: PaneKind, flex: number) => {
    const kind = ref?.kind ?? fallback;
    const Icon = PANE_ICONS[kind];
    const label = ref
      ? (title ?? 'Missing, choose again')
      : `Choose a ${kind === 'tutor' ? 'tutor conversation' : kind}`;
    return (
      <View
        style={[
          styles.pane,
          { flex, backgroundColor: colors.raised, borderColor: colors.hairline },
        ]}
      >
        <Icon
          size={iconSize.sm}
          color={ref ? colors.textSecondary : colors.textMuted}
          strokeWidth={iconStroke}
        />
        <Text
          variant="small"
          tone={ref && title ? undefined : 'muted'}
          numberOfLines={2}
          style={{ flex: 1 }}
        >
          {label}
        </Text>
      </View>
    );
  };
  return (
    <View
      style={styles.preview}
      accessibilityLabel={`Left ${Math.round(w.ratio * 100)}%, right ${Math.round((1 - w.ratio) * 100)}%`}
    >
      {side(w.left, left, t.panes[0], w.ratio)}
      {side(w.right, right, t.panes[1], 1 - w.ratio)}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { maxWidth: 920, width: '100%', alignSelf: 'flex-start', gap: space[3] },
  card: { gap: space[3] },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  title: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[3] },
  preview: { flexDirection: 'row', gap: space[2], height: 72 },
  pane: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[2],
    padding: space[3],
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tools: { flexDirection: 'row', flexWrap: 'wrap', gap: space[4] },
  tool: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
});
