import { useLocalSearchParams, useRouter } from 'expo-router';
import { ClipboardList, FileText, PenLine, Plus, Sparkles, Wand2 } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, DateTimeField, Divider, EmptyState, PressableScale, Screen, SectionHeader, SegmentedControl, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import { documentsRepo } from '@/database/repositories/documents';
import { syllabusRepo } from '@/database/repositories/syllabus';
import { Badge, Chip, type BadgeTone } from '@/features/practice/components';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { useAiConfigured } from '@/services/ai/connection';
import { mutate } from '@/stores/dataStore';
import { confirm, readableError, showError, showToast } from '@/stores/overlayStore';
import { defaultCourseColor } from '@/theme/colors';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, space } from '@/theme/tokens';
import type { Course, ID } from '@/types/models';
import { format, formatMinutes, weekdayNames } from '@/utils/date';

import { documentText, extractWithAi, MAX_SYLLABUS_CHARS } from './extract';
import { heuristicExtract } from './heuristic';
import {
  buildReview,
  matchCourse,
  planFromReview,
  reviewProblems,
  STATUS_LABELS,
  type ReviewItem,
  type ReviewStatus,
  type SyllabusReview,
} from './review';
import { ASSESSMENT_KIND_LABELS, EMPTY_EXTRACTION, isExamKind, SYLLABUS_ASSESSMENT_KINDS, type SyllabusExtraction } from './schema';

type SourceKind = 'document' | 'text' | 'manual';

type Loaded = {
  extraction: SyllabusExtraction;
  warnings: string[];
  sourceKind: SourceKind;
  documentId: ID | null;
};

/**
 * Syllabus import: read a syllabus (imported PDF or pasted text, with or
 * without the AI server), review every item against what already exists,
 * then create only what was confirmed.
 */
export function SyllabusImportScreen() {
  const { courseId } = useLocalSearchParams<{ courseId?: string }>();
  const courses = useQuery(() => coursesRepo.list(db()), ['courses']);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  if (courses.loading) return null;
  if (!loaded) return <SourceStep presetCourseId={courseId ?? null} onLoaded={setLoaded} />;
  return <ReviewStep loaded={loaded} courses={courses.data ?? []} presetCourseId={courseId ?? null} onBack={() => setLoaded(null)} />;
}

// ---- Step 1: source -------------------------------------------------------------------

function SourceStep({ presetCourseId, onLoaded }: { presetCourseId: string | null; onLoaded: (l: Loaded) => void }) {
  const { colors } = useTheme();
  const aiReady = useAiConfigured();
  const docs = useQuery(() => documentsRepo.list(db()), ['documents']);
  const [mode, setMode] = useState<'document' | 'text'>('document');
  const [docId, setDocId] = useState<ID | null>(null);
  const [docInfo, setDocInfo] = useState<{ id: ID; text: string; pages: number; status: string } | null>(null);
  const [pasted, setPasted] = useState('');
  const [busy, setBusy] = useState<'ai' | 'local' | null>(null);
  const abort = useRef<AbortController | null>(null);

  const list = [...(docs.data ?? [])].sort((a, b) => Number(b.courseId === presetCourseId) - Number(a.courseId === presetCourseId));
  const text = mode === 'document' ? (docInfo?.id === docId ? (docInfo?.text ?? '') : '') : pasted;

  const pick = (id: ID) => {
    setDocId(id);
    documentText(id)
      .then((info) => setDocInfo({ id, ...info }))
      .catch(showError);
  };

  const read = async (how: 'ai' | 'local') => {
    if (!text.trim()) return;
    setBusy(how);
    const controller = new AbortController();
    abort.current = controller;
    try {
      const now = Date.now();
      const result = how === 'ai' ? await extractWithAi(text, now, controller.signal) : heuristicExtract(text, now);
      onLoaded({ ...result, sourceKind: mode, documentId: mode === 'document' ? docId : null });
    } catch (e) {
      if (!controller.signal.aborted) showError(e, 'The syllabus could not be read');
    } finally {
      abort.current = null;
      setBusy(null);
    }
  };

  const docNote = (() => {
    if (mode !== 'document' || !docId || docInfo?.id !== docId) return null;
    if (docInfo.text.trim()) {
      const clipped = docInfo.text.length > MAX_SYLLABUS_CHARS ? ' Only the first part will be sent to the AI.' : '';
      return `${docInfo.pages} ${docInfo.pages === 1 ? 'page' : 'pages'} of text found.${clipped}`;
    }
    return docInfo.status === 'none' || docInfo.status === 'pending'
      ? 'Emerald has not read the text of this PDF yet. Open it once, or paste the text instead.'
      : 'This PDF has no text layer (it may be scanned). Paste the text instead.';
  })();

  return (
    <Screen back title="Import a syllabus" subtitle="Nothing is created until you review and confirm each item.">
      <View style={{ gap: space[5], maxWidth: 760 }}>
        <SegmentedControl
          accessibilityLabel="Source"
          options={[
            { value: 'document', label: 'Imported PDF' },
            { value: 'text', label: 'Paste text' },
          ]}
          value={mode}
          onChange={setMode}
        />
        {mode === 'document' ? (
          <Card>
            <SectionHeader title="Choose the syllabus" />
            {list.length ? (
              list.slice(0, 30).map((d, i) => (
                <View key={d.id}>
                  {i ? <Divider /> : null}
                  <PressableScale
                    static
                    accessibilityRole="radio"
                    accessibilityState={{ selected: d.id === docId }}
                    accessibilityLabel={d.title}
                    onPress={() => pick(d.id)}
                    style={styles.row}
                  >
                    <FileText size={iconSize.sm} color={colors.textMuted} strokeWidth={iconStroke} />
                    <Text style={{ flex: 1 }} numberOfLines={1} tone={d.id === docId ? 'accent' : 'primary'}>
                      {d.title}
                    </Text>
                    <Text variant="mono" tone="muted" tabular>
                      {d.pageCount} p
                    </Text>
                  </PressableScale>
                </View>
              ))
            ) : (
              <EmptyState compact icon={FileText} title="No PDFs imported" body="Import the syllabus PDF in Documents, or paste its text." />
            )}
            {docNote ? (
              <Text variant="small" tone="secondary" style={{ marginTop: space[3] }}>
                {docNote}
              </Text>
            ) : null}
          </Card>
        ) : (
          <TextField label="Syllabus text" value={pasted} onChangeText={setPasted} multiline placeholder="Paste the whole syllabus here" style={{ minHeight: 220 }} />
        )}
        <View style={styles.actions}>
          {aiReady ? (
            <Button label="Read with AI" variant="primary" icon={Sparkles} loading={busy === 'ai'} disabled={!text.trim() || busy != null} onPress={() => read('ai')} />
          ) : null}
          <Button
            label="Read without AI"
            variant={aiReady ? 'secondary' : 'primary'}
            icon={Wand2}
            loading={busy === 'local'}
            disabled={!text.trim() || busy != null}
            onPress={() => read('local')}
          />
          {busy === 'ai' ? <Button label="Cancel" variant="ghost" onPress={() => abort.current?.abort()} /> : null}
          <Button
            label="Enter by hand"
            variant="ghost"
            icon={PenLine}
            disabled={busy != null}
            onPress={() => onLoaded({ extraction: EMPTY_EXTRACTION, warnings: [], sourceKind: 'manual', documentId: null })}
          />
        </View>
        <Text variant="small" tone="muted">
          {aiReady
            ? 'The AI reads dates, weights and topics from free text. Without AI, Emerald finds lines like "Week 3: Fourier series" or "Midterm, Oct 14, 30%".'
            : 'Without the AI server, Emerald finds lines like "Week 3: Fourier series" or "Midterm, Oct 14, 30%". Anything it misses can be added on the next screen.'}
        </Text>
      </View>
    </Screen>
  );
}

// ---- Step 2: review --------------------------------------------------------------------

const STATUS_TONES: Record<ReviewStatus, BadgeTone> = { new: 'accent', duplicate: 'neutral', changed: 'warning' };

function ReviewStep({ loaded, courses, presetCourseId, onBack }: { loaded: Loaded; courses: Course[]; presetCourseId: string | null; onBack: () => void }) {
  const router = useRouter();
  const { twoColumns } = useLayout();
  const { extraction } = loaded;
  const initialMatch = presetCourseId ? { courseId: presetCourseId, reason: null as string | null } : matchCourse(extraction.course, courses);

  const [targetId, setTargetId] = useState<ID | null>(initialMatch?.courseId ?? null);
  const [review, setReview] = useState<SyllabusReview | null>(null);
  const [builtFor, setBuiltFor] = useState<ID | null | undefined>(undefined);
  // What already exists in the chosen course; tagged with the course so a stale result is never used.
  const snapshot = useQuery(
    async () => ({ courseId: targetId, snap: targetId ? await syllabusRepo.snapshot(db(), targetId) : null }),
    ['courses', 'topics', 'exams', 'assignments', 'meetings', 'knowledge'],
    [targetId],
  );
  const [newCourse, setNewCourse] = useState({ name: extraction.course.name, code: extraction.course.code, professor: extraction.course.professor });
  const [fillCourse, setFillCourse] = useState(true);
  const [topicConcepts, setTopicConcepts] = useState(true);
  const [policies, setPolicies] = useState<boolean[]>(() => extraction.policies.map(() => true));
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const nextKey = useRef(0);

  // (Re)builds the review once the chosen course's snapshot has arrived. Changing the course starts over.
  if (builtFor !== targetId && snapshot.data && snapshot.data.courseId === targetId) {
    setBuiltFor(targetId);
    const reason = targetId != null && targetId === initialMatch?.courseId ? (initialMatch.reason ?? null) : null;
    setReview(buildReview(extraction, snapshot.data.snap, reason));
  }

  if (snapshot.error) {
    return (
      <Screen back title="Review the syllabus">
        <EmptyState icon={ClipboardList} title="The course could not be loaded" body={snapshot.error.message} action={<Button label="Start over" onPress={onBack} />} />
      </Screen>
    );
  }
  if (!review || builtFor !== targetId) return null;

  const update = (fn: (r: SyllabusReview) => SyllabusReview) => setReview((r) => (r ? fn(r) : r));
  const patch = <K extends 'topics' | 'assessments' | 'meetings' | 'objectives'>(list: K, key: string, change: Partial<SyllabusReview[K][number]>) =>
    update((r) => ({ ...r, [list]: (r[list] as ReviewItem<unknown>[]).map((i) => (i.key === key ? { ...i, ...change } : i)) }));
  const fresh = (prefix: string) => `${prefix}-new-${nextKey.current++}`;

  const requirements = extraction.policies.filter((_, i) => policies[i]);
  const { plan, counts } = planFromReview(review, {
    newCourse: targetId ? null : { ...newCourse, color: defaultCourseColor, icon: 'book-open' },
    applyCourseUpdates: fillCourse,
    topicConcepts,
    requirements,
  });
  const problems = reviewProblems(review, targetId ? null : newCourse.name);
  const nothing = counts.create + counts.update === 0;

  const apply = async () => {
    const ok = await confirm({
      title: 'Add to Emerald?',
      message: [
        counts.create ? `${counts.create} new ${counts.create === 1 ? 'item' : 'items'}` : null,
        counts.update ? `${counts.update} ${counts.update === 1 ? 'update' : 'updates'} to existing items` : null,
        counts.skip ? `${counts.skip} skipped` : null,
      ]
        .filter(Boolean)
        .join(', ') + '.',
      confirmLabel: 'Confirm',
    });
    if (!ok) return;
    setSaving(true);
    try {
      const result = await mutate(['courses', 'meetings', 'topics', 'exams', 'assignments', 'knowledge', 'events'], () =>
        syllabusRepo.apply(db(), plan, { sourceKind: loaded.sourceKind, documentId: loaded.documentId, extraction }, Date.now()),
      );
      showToast({ message: `Syllabus imported: ${result.created} added, ${result.updated} updated` });
      router.replace(`/courses/${result.courseId}`);
    } catch (e) {
      showError(e, 'The syllabus could not be imported');
      setSaving(false);
    }
  };

  const courseCard = (
    <Card>
      <SectionHeader title="Course" />
      <View style={styles.chips}>
        <Chip label="New course" selected={targetId == null} onPress={() => setTargetId(null)} />
        {courses.map((c) => (
          <Chip key={c.id} label={c.code || c.name} selected={targetId === c.id} onPress={() => setTargetId(c.id)} />
        ))}
      </View>
      {review.matchReason ? (
        <Text variant="small" tone="secondary" style={{ marginTop: space[2] }}>
          Matched: {review.matchReason}.
        </Text>
      ) : null}
      {targetId == null ? (
        <View style={{ gap: space[3], marginTop: space[4] }}>
          <TextField label="Name" required value={newCourse.name} onChangeText={(name) => setNewCourse((c) => ({ ...c, name }))} placeholder="Signals and systems" />
          <View style={styles.pair}>
            <TextField label="Code" value={newCourse.code} onChangeText={(code) => setNewCourse((c) => ({ ...c, code }))} containerStyle={styles.half} />
            <TextField label="Professor" value={newCourse.professor} onChangeText={(professor) => setNewCourse((c) => ({ ...c, professor }))} containerStyle={styles.half} />
          </View>
        </View>
      ) : Object.keys(review.courseUpdates).length ? (
        <View style={[styles.chips, { marginTop: space[3] }]}>
          <Chip
            role="checkbox"
            selected={fillCourse}
            onPress={() => setFillCourse((v) => !v)}
            label={`Fill in ${[review.courseUpdates.code ? `code ${review.courseUpdates.code}` : null, review.courseUpdates.professor ? `professor ${review.courseUpdates.professor}` : null].filter(Boolean).join(' and ')}`}
          />
        </View>
      ) : null}
      {extraction.course.officeHours || extraction.books.length ? (
        <Text variant="small" tone="muted" style={{ marginTop: space[3] }}>
          Office hours and books are kept with the import and shown in the Command Center of each exam.
        </Text>
      ) : null}
    </Card>
  );

  const assessmentsCard = (
    <Card>
      <SectionHeader
        title="Exams and deadlines"
        detail={review.assessments.length ? String(review.assessments.length) : undefined}
        action={
          <Button
            label="Add"
            size="sm"
            icon={Plus}
            onPress={() => {
              const key = fresh('a');
              update((r) => ({ ...r, assessments: [...r.assessments, { key, value: { title: '', kind: 'exam', at: null, weightPercent: null, notes: '' }, status: 'new', existingId: null, changes: [], include: true }] }));
              setEditing(key);
            }}
          />
        }
      />
      {review.assessments.length ? (
        review.assessments.map((a, i) => {
          const v = a.value;
          const open = editing === a.key;
          const meta = [ASSESSMENT_KIND_LABELS[v.kind], v.at != null ? format.dateTime(v.at) : 'No date', v.weightPercent != null ? `${v.weightPercent}%` : null].filter(Boolean).join('  ·  ');
          return (
            <View key={a.key}>
              {i ? <Divider /> : null}
              <ItemRow
                item={a}
                title={v.title || 'Untitled'}
                meta={a.changes.length ? a.changes.join('; ') : meta}
                onToggle={() => patch('assessments', a.key, { include: !a.include })}
                onEdit={() => setEditing(open ? null : a.key)}
                editing={open}
              />
              {open ? (
                <View style={styles.editor}>
                  <TextField label="Title" value={v.title} onChangeText={(title) => patch('assessments', a.key, { value: { ...v, title } })} />
                  <View style={styles.chips}>
                    {SYLLABUS_ASSESSMENT_KINDS.map((k) => (
                      <Chip key={k} label={ASSESSMENT_KIND_LABELS[k]} selected={v.kind === k} onPress={() => patch('assessments', a.key, { value: { ...v, kind: k } })} />
                    ))}
                  </View>
                  <DateTimeField
                    label={isExamKind(v.kind) ? 'Date and time' : 'Due'}
                    required={isExamKind(v.kind)}
                    value={v.at}
                    onChange={(at) => patch('assessments', a.key, { value: { ...v, at } })}
                    defaultMinutes={isExamKind(v.kind) ? 9 * 60 : 23 * 60 + 59}
                  />
                  <TextField
                    label="Weight"
                    helper="Percent of the final grade"
                    keyboardType="decimal-pad"
                    value={v.weightPercent != null ? String(v.weightPercent) : ''}
                    onChangeText={(t) => {
                      const n = Number(t.replace(',', '.'));
                      patch('assessments', a.key, { value: { ...v, weightPercent: t.trim() && Number.isFinite(n) ? n : null } });
                    }}
                  />
                </View>
              ) : null}
            </View>
          );
        })
      ) : (
        <Text tone="muted">None found.</Text>
      )}
    </Card>
  );

  const topicsCard = (
    <Card>
      <SectionHeader
        title="Topics"
        detail={review.topics.length ? String(review.topics.length) : undefined}
        action={
          <Button
            label="Add"
            size="sm"
            icon={Plus}
            onPress={() => {
              const key = fresh('t');
              update((r) => ({ ...r, topics: [...r.topics, { key, value: '', status: 'new', existingId: null, changes: [], include: true }] }));
              setEditing(key);
            }}
          />
        }
      />
      {review.topics.length ? (
        review.topics.map((t, i) => (
          <View key={t.key}>
            {i ? <Divider /> : null}
            <ItemRow
              item={t}
              title={t.value || 'Untitled'}
              onToggle={() => patch('topics', t.key, { include: !t.include })}
              onEdit={t.existingId ? undefined : () => setEditing(editing === t.key ? null : t.key)}
              editing={editing === t.key}
            />
            {editing === t.key ? (
              <View style={styles.editor}>
                <TextField label="Topic" value={t.value} onChangeText={(value) => patch('topics', t.key, { value })} autoFocus />
              </View>
            ) : null}
          </View>
        ))
      ) : (
        <Text tone="muted">None found.</Text>
      )}
      {review.topics.some((t) => t.include && !t.existingId) ? (
        <View style={[styles.chips, { marginTop: space[3] }]}>
          <Chip role="checkbox" selected={topicConcepts} onPress={() => setTopicConcepts((v) => !v)} label="Track new topics in the knowledge map" />
        </View>
      ) : null}
    </Card>
  );

  const days = weekdayNames('short');
  const meetingsCard = review.meetings.length ? (
    <Card>
      <SectionHeader title="Class times" detail={String(review.meetings.length)} />
      {review.meetings.map((m, i) => (
        <View key={m.key}>
          {i ? <Divider /> : null}
          <ItemRow
            item={m}
            title={`${days[m.value.weekday]} ${formatMinutes(m.value.startMinute)}–${formatMinutes(m.value.endMinute)}`}
            meta={[m.value.kind, m.value.location].filter(Boolean).join('  ·  ')}
            onToggle={() => patch('meetings', m.key, { include: !m.include })}
          />
        </View>
      ))}
    </Card>
  ) : null;

  const objectivesCard = review.objectives.length ? (
    <Card>
      <SectionHeader title="Learning objectives" detail={String(review.objectives.length)} />
      <Text variant="small" tone="muted" style={{ marginBottom: space[2] }}>
        Ticked objectives become concepts, so you can track how well you know each one.
      </Text>
      {review.objectives.map((o, i) => (
        <View key={o.key}>
          {i ? <Divider /> : null}
          <ItemRow item={o} title={o.value} onToggle={() => patch('objectives', o.key, { include: !o.include })} />
        </View>
      ))}
    </Card>
  ) : null;

  const policiesCard = extraction.policies.length ? (
    <Card>
      <SectionHeader title="Exam rules" />
      <Text variant="small" tone="muted" style={{ marginBottom: space[2] }}>
        Ticked rules are added to the requirements of each exam created or updated here.
      </Text>
      {extraction.policies.map((p, i) => (
        <PressableScale
          key={i}
          static
          accessibilityRole="checkbox"
          accessibilityState={{ checked: policies[i] }}
          accessibilityLabel={p}
          onPress={() => setPolicies((list) => list.map((v, j) => (j === i ? !v : v)))}
          style={styles.row}
        >
          <CheckBox checked={!!policies[i]} />
          <Text style={{ flex: 1 }}>{p}</Text>
        </PressableScale>
      ))}
    </Card>
  ) : null;

  return (
    <Screen
      back
      title="Review the syllabus"
      subtitle="Tick what to add. Items already in Emerald are unticked; changed dates are shown."
      actions={<Button label="Start over" variant="ghost" onPress={onBack} />}
    >
      <View style={{ gap: space[5] }}>
        {loaded.warnings.length ? (
          <Card>
            <SectionHeader title="Check these" />
            {loaded.warnings.map((w, i) => (
              <Text key={i} variant="small" tone="warning">
                {w}
              </Text>
            ))}
          </Card>
        ) : null}
        {twoColumns ? (
          <View style={styles.columns}>
            <View style={styles.col}>
              {courseCard}
              {assessmentsCard}
              {policiesCard}
            </View>
            <View style={styles.col}>
              {topicsCard}
              {meetingsCard}
              {objectivesCard}
            </View>
          </View>
        ) : (
          <View style={{ gap: space[5] }}>
            {courseCard}
            {assessmentsCard}
            {topicsCard}
            {meetingsCard}
            {objectivesCard}
            {policiesCard}
          </View>
        )}
        <Card>
          <View style={styles.footer}>
            <View style={{ flex: 1, gap: space[1], minWidth: 220 }}>
              <Text variant="bodyMedium">
                {nothing ? 'Nothing to add' : `${counts.create} to add, ${counts.update} to update`}
                {counts.skip ? <Text tone="secondary">{`, ${counts.skip} skipped`}</Text> : null}
              </Text>
              {problems.map((p) => (
                <Text key={p} variant="small" tone="danger">
                  {p}
                </Text>
              ))}
            </View>
            <Button label="Confirm and add" variant="primary" icon={ClipboardList} loading={saving} disabled={nothing || problems.length > 0 || saving} onPress={() => apply().catch((e) => showToast({ message: readableError(e) }))} />
          </View>
        </Card>
      </View>
    </Screen>
  );
}

function ItemRow<T>({
  item,
  title,
  meta,
  onToggle,
  onEdit,
  editing,
}: {
  item: ReviewItem<T>;
  title: string;
  meta?: string;
  onToggle: () => void;
  onEdit?: () => void;
  editing?: boolean;
}) {
  return (
    <View style={styles.row}>
      <PressableScale
        static
        accessibilityRole="checkbox"
        accessibilityState={{ checked: item.include }}
        accessibilityLabel={`Add ${title}`}
        onPress={onToggle}
        style={styles.toggle}
      >
        <CheckBox checked={item.include} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={2} style={{ opacity: item.include ? 1 : 0.6 }}>
            {title}
          </Text>
          {meta ? (
            <Text variant="small" tone={item.status === 'changed' ? 'warning' : 'secondary'} numberOfLines={2}>
              {meta}
            </Text>
          ) : null}
        </View>
      </PressableScale>
      <Badge label={STATUS_LABELS[item.status]} tone={STATUS_TONES[item.status]} />
      {onEdit ? <Button label={editing ? 'Done' : 'Edit'} size="sm" variant="ghost" onPress={onEdit} /> : null}
    </View>
  );
}

function CheckBox({ checked }: { checked: boolean }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.box,
        checked ? { borderColor: colors.accent, borderWidth: 6 } : { borderColor: colors.hairlineStrong, borderWidth: 1.5 },
      ]}
      importantForAccessibility="no"
    />
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 52, paddingVertical: space[2] },
  toggle: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[3] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3], alignItems: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  pair: { flexDirection: 'row', gap: space[3], flexWrap: 'wrap' },
  half: { flex: 1, minWidth: 160 },
  editor: { gap: space[3], paddingBottom: space[4], paddingLeft: space[8] },
  columns: { flexDirection: 'row', gap: space[5], alignItems: 'flex-start' },
  col: { flex: 1, gap: space[5] },
  footer: { flexDirection: 'row', alignItems: 'center', gap: space[4], flexWrap: 'wrap' },
  box: { width: 20, height: 20, borderRadius: 5 },
});
