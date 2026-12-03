import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { FieldLabel, FormSheet, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import {
  clampRatio,
  parsePane,
  validateWorkspace,
  WORKSPACE_TEMPLATES,
  WORKSPACE_TOOLS,
  workspacesRepo,
  type Workspace,
  type WorkspaceInput,
  type WorkspaceTemplate,
  type WorkspaceTool,
} from '@/database/repositories/workspaces';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { FilterChips } from '@/features/flashcards/FilterChips';
import { Chip } from '@/features/practice/components';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, space } from '@/theme/tokens';
import type { Course } from '@/types/models';

import { TEMPLATES, TOOL_INFO } from './templates';

type Params = { id?: string; left?: string; right?: string; ratio?: string };

async function load(id: string | undefined) {
  const [courses, workspace] = await Promise.all([
    coursesRepo.list(db()),
    id ? workspacesRepo.get(db(), id) : Promise.resolve(null),
  ]);
  return { courses, workspace };
}

/** A new workspace from a template, from the current split view, or an existing one to edit. */
export function WorkspaceFormScreen() {
  const params = useLocalSearchParams<Params>();
  const data = useQuery(() => load(params.id), [], [params.id]);
  if (data.loading) return null;
  if (!data.data || (params.id && !data.data.workspace)) {
    return (
      <FormSheet title="Workspace" saveLabel="Close" onSave={() => undefined}>
        <Text tone="secondary">
          {data.error ? data.error.message : 'This workspace no longer exists.'}
        </Text>
      </FormSheet>
    );
  }
  const fromSplit =
    !params.id && (params.left != null || params.right != null || params.ratio != null);
  const start: WorkspaceInput = data.data.workspace ?? {
    name: '',
    template: 'lecture',
    left: parsePane(params.left),
    right: parsePane(params.right),
    ratio: params.ratio != null ? clampRatio(Number(params.ratio)) : TEMPLATES.lecture.ratio,
    tools: TEMPLATES.lecture.tools,
    courseId: null,
  };
  return (
    <WorkspaceForm
      key={data.data.workspace?.id ?? 'new'}
      courses={data.data.courses}
      initial={data.data.workspace}
      start={start}
      fromSplit={fromSplit}
    />
  );
}

function WorkspaceForm({
  courses,
  initial,
  start,
  fromSplit,
}: {
  courses: Course[];
  initial: Workspace | null;
  start: WorkspaceInput;
  fromSplit: boolean;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const [name, setName] = useState(start.name);
  const [template, setTemplate] = useState<WorkspaceTemplate>(start.template);
  const [tools, setTools] = useState<WorkspaceTool[]>(start.tools);
  const [courseId, setCourseId] = useState<string | null>(start.courseId);
  const [ratio, setRatio] = useState(start.ratio);
  const [dirty, setDirty] = useState(false);

  const pickTemplate = (t: WorkspaceTemplate) => {
    setTemplate(t);
    // A new workspace takes the template's tools and proportions; an existing one keeps what was chosen.
    if (!initial) {
      setTools(TEMPLATES[t].tools);
      if (!fromSplit) setRatio(TEMPLATES[t].ratio);
    }
    setDirty(true);
  };
  const toggleTool = (t: WorkspaceTool) => {
    setTools((cur) =>
      cur.includes(t)
        ? cur.filter((x) => x !== t)
        : WORKSPACE_TOOLS.filter((x) => x === t || cur.includes(x)),
    );
    setDirty(true);
  };

  const input: WorkspaceInput = {
    name,
    template,
    left: start.left,
    right: start.right,
    ratio,
    tools,
    courseId,
  };
  const problem = validateWorkspace(input);

  const save = async () => {
    let created: string | null = null;
    await mutate(['workspaces'], async () => {
      if (initial) await workspacesRepo.update(db(), initial.id, input);
      else created = await workspacesRepo.create(db(), input);
    });
    // Saving the current split view replaces it with the saved workspace, so later changes are kept.
    if (created && fromSplit)
      setTimeout(() => router.replace({ pathname: '/split', params: { workspace: created! } }), 0);
  };

  return (
    <FormSheet
      title={initial ? 'Workspace' : fromSplit ? 'Save as a workspace' : 'New workspace'}
      saveLabel={initial ? 'Save' : 'Create'}
      onSave={save}
      canSave={!problem}
      dirty={dirty}
      onDelete={
        initial
          ? async () => {
              const ok = await confirm({
                title: 'Delete this workspace?',
                message:
                  'Only the saved layout is removed. The notebooks, documents and conversations in it are not touched.',
                confirmLabel: 'Delete',
                destructive: true,
              });
              if (!ok) return false;
              await mutate(['workspaces'], () => workspacesRepo.remove(db(), initial.id));
              return true;
            }
          : undefined
      }
    >
      <TextField
        label="Name"
        required
        value={name}
        onChangeText={(v) => {
          setName(v);
          setDirty(true);
        }}
        placeholder="e.g. Calculus lectures, Signals homework"
      />
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Template" />
        <FilterChips
          accessibilityLabel="Template"
          value={template}
          onChange={pickTemplate}
          options={WORKSPACE_TEMPLATES.map((t) => ({ value: t, label: TEMPLATES[t].label }))}
        />
        <Text variant="small" tone="secondary">
          {TEMPLATES[template].description}
          {initial || fromSplit
            ? ''
            : `. Opens with the ${TEMPLATES[template].panes[0] === 'tutor' ? 'tutor' : TEMPLATES[template].panes[0]} on the left; choose what goes in each pane the first time.`}
        </Text>
      </View>
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Tools in the top bar" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {WORKSPACE_TOOLS.map((t) => {
            const Icon = TOOL_INFO[t].icon;
            const on = tools.includes(t);
            return (
              <Chip
                key={t}
                label={TOOL_INFO[t].label}
                selected={on}
                onPress={() => toggleTool(t)}
                leading={
                  <Icon
                    size={iconSize.sm}
                    color={on ? colors.accent : colors.textMuted}
                    strokeWidth={iconStroke}
                  />
                }
              />
            );
          })}
        </View>
      </View>
      <CoursePicker
        courses={courses}
        value={courseId}
        onChange={(v) => {
          setCourseId(v);
          setDirty(true);
        }}
        allowNone
      />
    </FormSheet>
  );
}
