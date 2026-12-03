import { useRouter } from 'expo-router';
import {
  Code,
  FilePlus2,
  Play,
  Save,
  ShieldCheck,
  Square,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react-native';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';

import {
  Button,
  Dot,
  EmptyState,
  FieldLabel,
  IconButton,
  PressableScale,
  Screen,
  SegmentedControl,
  Text,
} from '@/components/ui';
import { db } from '@/database/client';
import {
  codeSnippetsRepo,
  validateSnippet,
  type CodeSnippet,
  type SnippetInput,
  type SnippetOrigin,
} from '@/database/repositories/codeSnippets';
import { coursesRepo } from '@/database/repositories/courses';
import { knowledgeRepo, type Concept } from '@/database/repositories/knowledge';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { FilterChips } from '@/features/flashcards/FilterChips';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, radius, space } from '@/theme/tokens';
import type { Course } from '@/types/models';
import { format } from '@/utils/date';

import { CodeEditor } from './CodeEditor';
import { takeImportedCode } from './handoff';
import { CODE_LANGUAGES, LANGUAGES, type CodeLanguage } from './languages';
import { TIME_CHOICES } from './sandbox/protocol';
import type { RunResult, SessionState } from './sandbox/session';
import { useSandbox } from './sandbox/useSandbox';

type Loaded = { courses: Course[]; concepts: Concept[]; snippet: CodeSnippet | null };

async function load(snippetId: string | undefined): Promise<Loaded> {
  const [courses, concepts, snippet] = await Promise.all([
    coursesRepo.list(db()),
    knowledgeRepo.listConcepts(db()),
    snippetId ? codeSnippetsRepo.get(db(), snippetId) : Promise.resolve(null),
  ]);
  return { courses, concepts, snippet };
}

/** Route entry: a saved snippet when `snippetId` is set, otherwise a scratch file (or code handed over from a message). */
export function CodeScreen({ snippetId }: { snippetId?: string }) {
  const data = useQuery(() => load(snippetId), [], [snippetId]);
  // Taken once per screen: code handed over from a message is placed in the editor, never run.
  const [imported, setImported] = useState(() => (snippetId ? null : takeImportedCode()));
  // Once a saved snippet is opened, a later New starts from scratch rather than the imported code.
  if (snippetId && imported) setImported(null);
  if (data.loading)
    return (
      <Screen title="Code" back scroll={false}>
        {null}
      </Screen>
    );
  if (!data.data || (snippetId && !data.data.snippet)) {
    return (
      <Screen title="Code" back>
        <EmptyState
          icon={Code}
          title="Snippet not found"
          body={data.error ? data.error.message : 'It may have been deleted.'}
        />
      </Screen>
    );
  }
  const d = data.data;
  const start: Draft = d.snippet
    ? {
        id: d.snippet.id,
        title: d.snippet.title,
        language: d.snippet.language,
        code: d.snippet.code,
        courseId: d.snippet.courseId,
        conceptId: d.snippet.conceptId,
        origin: d.snippet.origin,
      }
    : imported
      ? {
          id: null,
          title: 'Imported code',
          language: imported.language,
          code: imported.code,
          courseId: null,
          conceptId: null,
          origin: 'imported',
        }
      : {
          id: null,
          title: 'Scratch',
          language: 'javascript',
          code: LANGUAGES.javascript.starter,
          courseId: null,
          conceptId: null,
          origin: 'user',
        };
  return (
    <Workbench
      key={d.snippet?.id ?? 'new'}
      start={start}
      courses={d.courses}
      concepts={d.concepts}
    />
  );
}

type Draft = {
  id: string | null;
  title: string;
  language: CodeLanguage;
  code: string;
  courseId: string | null;
  conceptId: string | null;
  origin: SnippetOrigin;
};

const same = (a: Draft, b: Draft) =>
  a.title === b.title &&
  a.language === b.language &&
  a.code === b.code &&
  a.courseId === b.courseId &&
  a.conceptId === b.conceptId;

function Workbench({
  start,
  courses,
  concepts,
}: {
  start: Draft;
  courses: Course[];
  concepts: Concept[];
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const { twoColumns } = useLayout();
  const { session, state, frame } = useSandbox();
  const [draft, setDraft] = useState<Draft>(start);
  const [saved, setSaved] = useState<Draft | null>(start.id ? start : null);
  const [showImportNote, setShowImportNote] = useState(start.origin === 'imported');
  const [panel, setPanel] = useState<'console' | 'snippets'>('console');
  const [timeMs, setTimeMs] = useState<number>(session.getLimits().timeMs);

  const info = LANGUAGES[draft.language];
  const dirty = !saved || !same(saved, draft);
  const running = state.phase === 'running' || state.phase === 'stopping';
  const edit = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const run = () => {
    setPanel('console');
    session.setLimits({ timeMs });
    session.run(draft.code, draft.language);
  };

  const save = async () => {
    const input: SnippetInput = {
      title: draft.title,
      language: draft.language,
      code: draft.code,
      courseId: draft.courseId,
      conceptId: draft.conceptId,
      origin: draft.origin,
    };
    const problem = validateSnippet(input);
    if (problem) {
      showError(new Error(problem));
      return;
    }
    try {
      const id = await mutate(['snippets'], async () => {
        if (draft.id) {
          await codeSnippetsRepo.update(db(), draft.id, input);
          return draft.id;
        }
        return codeSnippetsRepo.create(db(), input);
      });
      const next = { ...draft, id, title: draft.title.trim() };
      setDraft(next);
      setSaved(next);
      showToast({ message: draft.id ? 'Snippet saved' : 'Snippet saved to your library' });
    } catch (e) {
      showError(e, 'Could not save the snippet');
    }
  };

  const discardOk = async () => {
    if (!dirty || (!saved && draft.code === LANGUAGES[draft.language].starter)) return true;
    return confirm({
      title: 'Discard changes?',
      message: 'The code in the editor has not been saved.',
      confirmLabel: 'Discard',
      destructive: true,
    });
  };

  const open = async (s: CodeSnippet) => {
    if (s.id === draft.id) return;
    if (!(await discardOk())) return;
    if (running) session.stop();
    router.setParams({ snippet: s.id });
  };

  const newScratch = async () => {
    if (!(await discardOk())) return;
    if (running) session.stop();
    if (draft.id) {
      // A different route state: the screen remounts with a fresh scratch file.
      router.setParams({ snippet: '' });
      return;
    }
    const fresh: Draft = {
      id: null,
      title: 'Scratch',
      language: draft.language,
      code: LANGUAGES[draft.language].starter,
      courseId: draft.courseId,
      conceptId: draft.conceptId,
      origin: 'user',
    };
    setDraft(fresh);
    setSaved(null);
    setShowImportNote(false);
  };

  const switchLanguage = (language: CodeLanguage) => {
    if (language === draft.language) return;
    const isStarter = draft.code === LANGUAGES[draft.language].starter || !draft.code.trim();
    edit({ language, ...(isStarter ? { code: LANGUAGES[language].starter } : {}) });
  };

  return (
    <Screen
      title={draft.title.trim() || 'Code'}
      eyebrow="Lab · Code"
      back
      scroll={false}
      actions={
        <>
          <Button label="New" icon={FilePlus2} size="sm" onPress={newScratch} />
          <Button
            label={dirty ? 'Save' : 'Saved'}
            icon={Save}
            size="sm"
            disabled={!dirty}
            onPress={save}
          />
          {running ? (
            <Button
              label={state.phase === 'stopping' ? 'Stopping' : 'Stop'}
              icon={Square}
              size="sm"
              variant="danger"
              disabled={state.phase === 'stopping'}
              onPress={() => session.stop()}
            />
          ) : (
            <Button
              label="Run"
              icon={Play}
              size="sm"
              variant="primary"
              disabled={!info.runnable || state.phase !== 'ready'}
              accessibilityHint={
                info.runnable ? 'Runs the code in the isolated sandbox' : info.unavailableReason
              }
              onPress={run}
            />
          )}
        </>
      }
    >
      {frame}
      <View style={[styles.layout, twoColumns ? styles.row : styles.column]}>
        <View style={[styles.editorCol, twoColumns ? { flex: 3 } : { flex: 3, minHeight: 280 }]}>
          <View style={styles.editorHead}>
            <View style={styles.languages}>
              <SegmentedControl
                accessibilityLabel="Language"
                options={CODE_LANGUAGES.map((l) => ({ value: l, label: LANGUAGES[l].label }))}
                value={draft.language}
                onChange={switchLanguage}
              />
            </View>
            <TitleInput value={draft.title} onChange={(title) => edit({ title })} />
          </View>
          {showImportNote ? (
            <View
              style={[styles.note, { borderColor: colors.warning, backgroundColor: colors.raised }]}
              accessibilityRole="alert"
            >
              <TriangleAlert size={16} color={colors.warning} />
              <Text variant="small" tone="secondary" style={{ flex: 1 }}>
                This code came from a message or note. Read it before you run it: nothing runs until
                you press Run, and then only inside the sandbox.
              </Text>
              <IconButton
                icon={X}
                label="Dismiss"
                size={32}
                onPress={() => setShowImportNote(false)}
              />
            </View>
          ) : null}
          {!info.runnable ? (
            <View
              style={[
                styles.note,
                { borderColor: colors.hairline, backgroundColor: colors.raised },
              ]}
            >
              <Text variant="small" tone="secondary" style={{ flex: 1 }}>
                {info.unavailableReason}
              </Text>
            </View>
          ) : null}
          <CodeEditor
            value={draft.code}
            onChange={(code) => edit({ code })}
            language={draft.language}
          />
        </View>
        <View style={[styles.sideCol, twoColumns ? { flex: 2 } : { flex: 2, minHeight: 220 }]}>
          <SegmentedControl
            accessibilityLabel="Side panel"
            options={[
              { value: 'console', label: 'Console' },
              { value: 'snippets', label: 'Snippets' },
            ]}
            value={panel}
            onChange={setPanel}
          />
          {panel === 'console' ? (
            <ConsolePanel
              state={state}
              timeMs={timeMs}
              onTime={setTimeMs}
              onClear={() => session.clearOutput()}
              onRetry={() => session.reset()}
            />
          ) : (
            <SnippetsPanel
              draft={draft}
              courses={courses}
              concepts={concepts}
              onCourse={(courseId) => edit({ courseId, conceptId: null })}
              onConcept={(conceptId) => edit({ conceptId })}
              onOpen={open}
              onDeleted={(id) => {
                if (id === draft.id) {
                  setSaved(null);
                  edit({ id: null });
                }
              }}
            />
          )}
        </View>
      </View>
    </Screen>
  );
}

/** A compact field for the snippet name; the label is spoken by screen readers. */
function TitleInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { colors } = useTheme();
  return (
    <TextInput
      value={value}
      onChangeText={onChange}
      accessibilityLabel="Snippet name"
      placeholder="Snippet name"
      placeholderTextColor={colors.textMuted}
      maxLength={120}
      selectionColor={colors.primary}
      style={[
        styles.title,
        { color: colors.text, backgroundColor: colors.raised, borderColor: colors.hairline },
      ]}
    />
  );
}

function resultText(r: RunResult): string {
  const secs =
    r.durationMs >= 1000
      ? `${(r.durationMs / 1000).toFixed(1)} s`
      : `${Math.round(r.durationMs)} ms`;
  switch (r.status) {
    case 'ok':
      return `Finished in ${secs}${r.truncated ? ', output cut at the limit' : ''}`;
    case 'error':
      return r.error?.line ? `Error on line ${r.error.line}` : 'Error';
    case 'timeout':
      return `Stopped at the time limit (${secs})`;
    case 'cancelled':
      return `Stopped after ${secs}`;
    case 'output-limit':
      return `Stopped: too much output (${secs})`;
    case 'unavailable':
      return 'Not run';
    case 'crashed':
      return 'The sandbox crashed';
  }
}

function phaseLabel(state: SessionState): string {
  switch (state.phase) {
    case 'booting':
      return 'Starting the sandbox…';
    case 'ready':
      return 'Ready';
    case 'running':
      return 'Running…';
    case 'stopping':
      return 'Stopping…';
    case 'failed':
      return 'Unavailable';
  }
}

function ConsolePanel({
  state,
  timeMs,
  onTime,
  onClear,
  onRetry,
}: {
  state: SessionState;
  timeMs: number;
  onTime: (ms: number) => void;
  onClear: () => void;
  onRetry: () => void;
}) {
  const { colors } = useTheme();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const { result, output } = state;

  useEffect(() => {
    scroll.current?.scrollToEnd({ animated: false });
  }, [output.length, result]);

  return (
    <View
      style={[styles.console, { borderColor: colors.hairline, backgroundColor: colors.surface }]}
    >
      <View style={[styles.consoleHead, { borderBottomColor: colors.hairline }]}>
        <Dot
          color={
            state.phase === 'ready'
              ? colors.positive
              : state.phase === 'failed'
                ? colors.danger
                : colors.warning
          }
        />
        <Text variant="label" tone="secondary" style={{ flex: 1 }} accessibilityLiveRegion="polite">
          {phaseLabel(state)}
        </Text>
        <FilterChips
          accessibilityLabel="Time limit"
          options={TIME_CHOICES.map((ms) => ({ value: String(ms), label: `${ms / 1000} s` }))}
          value={String(timeMs)}
          onChange={(v) => onTime(Number(v))}
        />
        <IconButton
          icon={Trash2}
          label="Clear the console"
          size={32}
          disabled={output.length === 0 && !result}
          onPress={onClear}
        />
      </View>
      <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={styles.consoleBody}>
        {state.phase === 'failed' ? (
          <View style={{ gap: space[2] }}>
            <Text variant="small" tone="danger">
              {state.problem}
            </Text>
            <Button
              label="Restart the sandbox"
              size="sm"
              onPress={onRetry}
              style={{ alignSelf: 'flex-start' }}
            />
          </View>
        ) : output.length === 0 && !result ? (
          <Text variant="small" tone="muted">
            Output appears here when you press Run.
          </Text>
        ) : null}
        {output.map((line, i) => (
          <Text
            key={i}
            selectable
            style={[
              styles.out,
              {
                color:
                  line.stream === 'err'
                    ? colors.danger
                    : line.stream === 'system'
                      ? colors.textMuted
                      : colors.text,
              },
            ]}
          >
            {line.text}
          </Text>
        ))}
        {result ? (
          <View style={[styles.result, { borderTopColor: colors.hairline }]}>
            <Text
              variant="label"
              tone={
                result.status === 'ok'
                  ? 'secondary'
                  : result.status === 'cancelled'
                    ? 'muted'
                    : 'danger'
              }
            >
              {resultText(result)}
            </Text>
            {result.error ? (
              <Text selectable style={[styles.out, { color: colors.danger }]}>
                {result.error.message}
              </Text>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
      <View style={[styles.consoleFoot, { borderTopColor: colors.hairline }]}>
        <ShieldCheck size={14} color={colors.textMuted} />
        <Text variant="caption" tone="muted" style={{ flex: 1 }}>
          Runs in an isolated worker with no network, no storage and no access to Emerald or your
          data. Stops after {timeMs / 1000} s or 2,000 lines of output.
        </Text>
      </View>
    </View>
  );
}

type SnippetFilter = 'all' | 'course' | 'concept';

function SnippetsPanel({
  draft,
  courses,
  concepts,
  onCourse,
  onConcept,
  onOpen,
  onDeleted,
}: {
  draft: Draft;
  courses: Course[];
  concepts: Concept[];
  onCourse: (id: string | null) => void;
  onConcept: (id: string | null) => void;
  onOpen: (s: CodeSnippet) => void;
  onDeleted: (id: string) => void;
}) {
  const { colors } = useTheme();
  const [filter, setFilter] = useState<SnippetFilter>('all');
  const list = useQuery(() => codeSnippetsRepo.list(db()), ['snippets', 'courses', 'knowledge']);
  const courseConcepts = concepts.filter((c) => c.courseId === draft.courseId);
  const all = list.data ?? [];
  const shown = all.filter((s) =>
    filter === 'course'
      ? s.courseId === draft.courseId
      : filter === 'concept'
        ? !!draft.conceptId && s.conceptId === draft.conceptId
        : true,
  );

  const remove = async (s: CodeSnippet) => {
    const ok = await confirm({
      title: `Delete "${s.title}"?`,
      message: 'The snippet is deleted from this device.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    try {
      await mutate(['snippets'], () => codeSnippetsRepo.remove(db(), s.id));
      onDeleted(s.id);
    } catch (e) {
      showError(e, 'Could not delete the snippet');
    }
  };

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ gap: space[4], paddingBottom: space[6] }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ gap: space[3] }}>
        <CoursePicker
          courses={courses}
          value={draft.courseId}
          onChange={onCourse}
          allowNone
          label="File under course"
        />
        {courseConcepts.length ? (
          <View style={{ gap: space[2] }}>
            <FieldLabel label="Concept" />
            <FilterChips
              accessibilityLabel="Concept"
              options={[
                { value: '', label: 'None' },
                ...courseConcepts.map((c) => ({ value: c.id, label: c.name })),
              ]}
              value={draft.conceptId ?? ''}
              onChange={(v) => onConcept(v || null)}
            />
          </View>
        ) : null}
      </View>
      <View style={{ gap: space[2] }}>
        <FilterChips
          accessibilityLabel="Show snippets"
          options={[
            { value: 'all', label: 'All', count: all.length },
            { value: 'course', label: draft.courseId ? 'This course' : 'No course' },
            ...(draft.conceptId ? [{ value: 'concept' as const, label: 'This concept' }] : []),
          ]}
          value={filter}
          onChange={setFilter}
        />
        {shown.length === 0 ? (
          <Text variant="small" tone="muted">
            {all.length
              ? 'No snippets here yet.'
              : 'Saved snippets appear here. Name the code above and press Save.'}
          </Text>
        ) : (
          <View style={[styles.list, { borderColor: colors.hairline }]}>
            {shown.map((s, i) => (
              <View
                key={s.id}
                style={[
                  styles.snippetRow,
                  i > 0 && {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: colors.hairline,
                  },
                ]}
              >
                <PressableScale
                  static
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${s.title}`}
                  accessibilityState={{ selected: s.id === draft.id }}
                  onPress={() => onOpen(s)}
                  style={({ pressed }) => [
                    styles.snippetMain,
                    {
                      backgroundColor:
                        s.id === draft.id
                          ? colors.accentSoft
                          : pressed
                            ? colors.pressed
                            : 'transparent',
                    },
                  ]}
                >
                  {s.courseColor ? <Dot color={s.courseColor} /> : null}
                  <View style={{ flex: 1 }}>
                    <Text variant="body" numberOfLines={1}>
                      {s.title}
                    </Text>
                    <Text variant="small" tone="muted" numberOfLines={1}>
                      {[
                        LANGUAGES[s.language].label,
                        s.conceptName ?? s.courseName,
                        format.dayMonth(s.updatedAt),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                </PressableScale>
                <IconButton
                  icon={Trash2}
                  label={`Delete ${s.title}`}
                  size={36}
                  onPress={() => remove(s)}
                />
              </View>
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  languages: { width: 220 },
  layout: { flex: 1, gap: space[4], paddingBottom: space[4] },
  row: { flexDirection: 'row' },
  column: { flexDirection: 'column' },
  editorCol: { gap: space[3], minWidth: 0 },
  sideCol: { gap: space[3], minWidth: 0 },
  editorHead: { flexDirection: 'row', alignItems: 'center', gap: space[3], flexWrap: 'wrap' },
  title: {
    flex: 1,
    minWidth: 160,
    height: 36,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    paddingHorizontal: space[3],
    fontFamily: fontFamily.medium,
    fontSize: 14,
  },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    paddingLeft: space[3],
    paddingVertical: space[1],
  },
  console: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  consoleHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[3],
    paddingVertical: space[1],
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexWrap: 'wrap',
  },
  consoleBody: { padding: space[3], gap: 2 },
  consoleFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  out: { fontFamily: fontFamily.mono, fontSize: 13, lineHeight: 19 },
  result: {
    marginTop: space[2],
    paddingTop: space[2],
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: space[1],
  },
  list: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, overflow: 'hidden' },
  snippetRow: { flexDirection: 'row', alignItems: 'center', paddingRight: space[1] },
  snippetMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 52,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
  },
});
