import { useLocalSearchParams, useRouter } from 'expo-router';
import { Settings } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button, FieldLabel, FormSheet, SegmentedControl, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { blueprintsRepo, type BlueprintListItem } from '@/database/repositories/blueprints';
import { coursesRepo } from '@/database/repositories/courses';
import { practiceRepo } from '@/database/repositories/practice';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { MaterialNotice, MaterialPicker } from '@/features/material/MaterialPicker';
import { useQuery } from '@/hooks/useQuery';
import { useAiConfigured } from '@/services/ai/connection';
import type { MaterialItem } from '@/services/ai/material';
import { mutate } from '@/stores/dataStore';
import { showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import type { Course } from '@/types/models';

import { ASSESSMENT_LABELS } from './assessment';
import { blueprintPoints, blueprintQuestionCount } from './blueprint';
import { Chip, Stepper } from './components';
import { generateExam, MAX_GENERATED, MIN_GENERATED } from './generate';
import { QUESTION_TYPE_LABELS, QUESTION_TYPES, type Difficulty, type QuestionType } from './model';

export function GenerateExamScreen() {
  const { courseId, focus } = useLocalSearchParams<{ courseId?: string; focus?: string }>();
  const courses = useQuery(() => coursesRepo.list(db()), ['courses']);
  const blueprints = useQuery(() => blueprintsRepo.list(db()), ['practice']);
  if (courses.loading || blueprints.loading) return null;
  return <GenerateForm courses={courses.data ?? []} blueprints={blueprints.data ?? []} presetCourseId={courseId ?? null} presetFocus={focus ?? ''} />;
}

const DEFAULT_TYPES: QuestionType[] = ['multiple_choice', 'true_false', 'short_answer', 'math'];

function GenerateForm({
  courses,
  blueprints,
  presetCourseId,
  presetFocus,
}: {
  courses: Course[];
  blueprints: BlueprintListItem[];
  presetCourseId: string | null;
  presetFocus: string;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const aiReady = useAiConfigured();
  const [courseId, setCourseId] = useState<string | null>(presetCourseId);
  const [material, setMaterial] = useState<MaterialItem[]>([]);
  const [focus, setFocus] = useState(presetFocus);
  const [count, setCount] = useState(10);
  const [difficulty, setDifficulty] = useState<Difficulty>('mixed');
  const [types, setTypes] = useState<QuestionType[]>(DEFAULT_TYPES);
  const [timed, setTimed] = useState(false);
  const [minutes, setMinutes] = useState(30);
  const [progress, setProgress] = useState<string | null>(null);
  const [blueprintId, setBlueprintId] = useState<string | null>(null);
  const blueprint = blueprints.find((b) => b.id === blueprintId) ?? null;
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const toggleType = (t: QuestionType) => setTypes((list) => (list.includes(t) ? list.filter((x) => x !== t) : QUESTION_TYPES.filter((x) => x === t || list.includes(x))));
  const hasInput = material.length > 0 || focus.trim().length > 0;
  const canSave = aiReady && (blueprint != null || types.length > 0) && hasInput;

  const generate = async () => {
    if (!aiReady) throw new Error('Connect the AI server in Settings first.');
    const controller = new AbortController();
    abort.current = controller;
    setProgress('Preparing material');
    try {
      const course = courses.find((c) => c.id === courseId) ?? null;
      const result = await generateExam({
        material,
        count,
        difficulty,
        types,
        blueprint: blueprint?.spec ?? null,
        focus,
        courseName: course ? [course.code, course.name].filter(Boolean).join(' ') : null,
        signal: controller.signal,
        onProgress: setProgress,
      });
      if (!result.questions.length) {
        throw new Error(
          `The AI returned no usable questions${result.dropped ? ` (${result.dropped} invalid)` : ''}. Try again or change the options.`,
        );
      }
      setProgress('Saving');
      const id = await mutate(['practice'], () =>
        practiceRepo.create(
          db(),
          {
            title: result.title,
            description: focus.trim() ? `Focus: ${focus.trim()}` : '',
            courseId,
            timeLimitMinutes: timed ? minutes : (blueprint?.spec.timeLimitMinutes ?? null),
            difficulty,
          },
          { source: 'ai', sources: result.sources, questions: result.questions, blueprint: blueprint?.spec ?? null },
        ),
      );
      const n = result.questions.length;
      showToast({
        message: result.dropped
          ? `Created ${n} question${n === 1 ? '' : 's'}; ${result.dropped} invalid one${result.dropped === 1 ? ' was' : 's were'} left out. Check the answer keys before you start.`
          : `Created ${n} questions. Check the answer keys before you start.`,
      });
      return `/exams/${id}`;
    } finally {
      abort.current = null;
      setProgress(null);
    }
  };

  return (
    <FormSheet title="Generate a practice exam" saveLabel="Generate" onSave={generate} canSave={canSave}>
      {!aiReady ? (
        <View style={[styles.notice, { backgroundColor: colors.raised }]}>
          <Text variant="bodyMedium">The AI server is not connected</Text>
          <Text variant="small" tone="secondary">
            Add your server address and access token in Settings to generate exams. Writing exams by hand works without it.
          </Text>
          <View style={{ flexDirection: 'row' }}>
            <Button label="Open Settings" icon={Settings} size="sm" onPress={() => router.push('/settings')} />
          </View>
        </View>
      ) : null}
      <CoursePicker courses={courses} value={courseId} onChange={setCourseId} allowNone />
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Material" hint="PDF pages, notebook pages or photos" />
        <MaterialPicker value={material} onChange={setMaterial} courseId={courseId} />
      </View>
      <TextField
        label="Focus"
        value={focus}
        onChangeText={setFocus}
        placeholder="Chapters, topics or skills to practise"
        helper={material.length ? 'Optional.' : 'Without material, the exam is written from the focus text and general course knowledge.'}
      />
      {blueprints.length ? (
        <View style={{ gap: space[2] }}>
          <FieldLabel label="Blueprint" hint="The mix of question kinds to test" />
          <View style={styles.wrap}>
            <Chip label="None" selected={blueprintId == null} onPress={() => setBlueprintId(null)} />
            {blueprints.map((b) => (
              <Chip key={b.id} label={b.name} selected={blueprintId === b.id} onPress={() => setBlueprintId(b.id)} />
            ))}
          </View>
          {blueprint ? (
            <Text variant="small" tone="secondary">
              {blueprintQuestionCount(blueprint.spec)} questions, {blueprintPoints(blueprint.spec)} points:{' '}
              {blueprint.spec.sections.map((x) => `${x.count} ${ASSESSMENT_LABELS[x.assessment].toLowerCase()}`).join(', ')}
            </Text>
          ) : null}
        </View>
      ) : null}
      {blueprint ? null : <Stepper label="Questions" value={count} onChange={setCount} min={MIN_GENERATED} max={MAX_GENERATED} />}
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Difficulty" />
        <SegmentedControl
          accessibilityLabel="Difficulty"
          value={difficulty}
          onChange={setDifficulty}
          options={[
            { value: 'easy', label: 'Easy' },
            { value: 'medium', label: 'Medium' },
            { value: 'hard', label: 'Hard' },
            { value: 'mixed', label: 'Mixed' },
          ]}
        />
      </View>
      {blueprint ? null : (
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Question types" hint={types.length ? undefined : 'Choose at least one'} />
        <View style={styles.wrap}>
          {QUESTION_TYPES.map((t) => (
            <Chip key={t} role="checkbox" label={QUESTION_TYPE_LABELS[t]} selected={types.includes(t)} onPress={() => toggleType(t)} />
          ))}
        </View>
      </View>
      )}
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Time limit" />
        <SegmentedControl
          accessibilityLabel="Time limit"
          value={timed ? 'timed' : 'untimed'}
          onChange={(v) => setTimed(v === 'timed')}
          options={[
            { value: 'untimed', label: 'Untimed' },
            { value: 'timed', label: 'Timed' },
          ]}
        />
        {timed ? <Stepper label="Minutes" value={minutes} onChange={setMinutes} min={1} max={600} step={5} format={(n) => `${n} min`} /> : null}
      </View>
      <MaterialNotice items={material} />
      <Text variant="caption" tone="muted">
        When you tap Generate, the selected material, the focus text and these options are sent to your AI server and OpenAI to write the
        questions. Nothing is sent before that. AI answer keys can be wrong, so review them in the exam editor.
      </Text>
      {progress ? (
        <View style={styles.progress} accessibilityLiveRegion="polite">
          <ActivityIndicator size="small" color={colors.primary} />
          <Text variant="small" tone="secondary">
            {progress}
          </Text>
        </View>
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  notice: { borderRadius: radius.md, padding: space[4], gap: space[2] },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  progress: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
});
