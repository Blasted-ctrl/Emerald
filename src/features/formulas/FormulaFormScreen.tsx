import { useLocalSearchParams } from 'expo-router';
import { Plus, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { RichText } from '@/components/rich';
import { Button, FieldLabel, FormSheet, IconButton, PressableScale, SegmentedControl, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import {
  FORMULA_KIND_LABELS,
  FORMULA_KINDS,
  formulasRepo,
  validateFormula,
  type Formula,
  type FormulaKind,
  type FormulaVariable,
} from '@/database/repositories/formulas';
import { knowledgeRepo, type Concept } from '@/database/repositories/knowledge';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { FilterChips } from '@/features/flashcards/FilterChips';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, radius, space } from '@/theme/tokens';
import type { Course } from '@/types/models';

export function FormulaFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const courses = useQuery(() => coursesRepo.list(db()), ['courses']);
  const concepts = useQuery(() => knowledgeRepo.listConcepts(db()), ['knowledge']);
  const all = useQuery(() => formulasRepo.list(db()), ['formulas']);
  const existing = useQuery(async () => (id ? formulasRepo.get(db(), id) : null), [], [id]);
  if (courses.loading || existing.loading || concepts.loading || all.loading) return null;
  if (id && !existing.data) {
    return (
      <FormSheet title="Entry not found" saveLabel="Close" onSave={() => undefined}>
        <Text tone="secondary">This entry no longer exists.</Text>
      </FormSheet>
    );
  }
  return (
    <FormulaForm
      key={id ?? 'new'}
      initial={existing.data ?? null}
      courses={courses.data ?? []}
      concepts={concepts.data ?? []}
      others={(all.data ?? []).filter((f) => f.id !== id)}
    />
  );
}

const EMPTY_VAR: FormulaVariable = { symbol: '', meaning: '', unit: '' };

function FormulaForm({ initial, courses, concepts, others }: { initial: Formula | null; courses: Course[]; concepts: Concept[]; others: Formula[] }) {
  const { colors } = useTheme();
  const [kind, setKind] = useState<FormulaKind>(initial?.kind ?? 'formula');
  const [name, setName] = useState(initial?.name ?? '');
  const [expression, setExpression] = useState(initial?.expression ?? '');
  const [purpose, setPurpose] = useState(initial?.purpose ?? '');
  const [variables, setVariables] = useState<FormulaVariable[]>(initial?.variables.length ? initial.variables : [EMPTY_VAR]);
  const [assumptions, setAssumptions] = useState(initial?.assumptions ?? '');
  const [derivation, setDerivation] = useState(initial?.derivation ?? '');
  const [example, setExample] = useState(initial?.example ?? '');
  const [mistakes, setMistakes] = useState(initial?.mistakes ?? '');
  const [sources, setSources] = useState((initial?.sources ?? []).join('\n'));
  const [domain, setDomain] = useState(initial?.domain ?? '');
  const [courseId, setCourseId] = useState<string | null>(initial?.courseId ?? null);
  const [conceptId, setConceptId] = useState<string | null>(initial?.conceptId ?? null);
  const [related, setRelated] = useState<string[]>(initial?.related ?? []);
  const [dirty, setDirty] = useState(false);

  const touch =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      setDirty(true);
    };

  const input = {
    kind,
    name,
    expression,
    purpose,
    variables,
    assumptions,
    derivation,
    example,
    mistakes,
    sources: sources.split('\n'),
    domain,
    courseId,
    conceptId,
    related,
  };
  const problem = validateFormula(input);
  const conceptChoices = concepts.filter((c) => !courseId || c.courseId === courseId || c.id === conceptId).slice(0, 24);

  const setVar = (i: number, patch: Partial<FormulaVariable>) => touch(setVariables)(variables.map((v, j) => (j === i ? { ...v, ...patch } : v)));

  const save = async () => {
    if (problem) throw new Error(problem);
    await mutate(['formulas'], async () => {
      if (initial) await formulasRepo.update(db(), initial.id, input);
      else {
        await formulasRepo.create(db(), input);
        showToast({ message: `${name.trim()} added` });
      }
    });
  };

  return (
    <FormSheet
      title={initial ? 'Edit entry' : 'New formula'}
      saveLabel={initial ? 'Save' : 'Add to library'}
      onSave={save}
      canSave={!problem}
      dirty={dirty}
      afterDeleteHref="/formulas"
      onDelete={
        initial
          ? async () => {
              const ok = await confirm({
                title: `Delete ${initial.name}?`,
                message: 'It is removed from the library and from the related lists of other entries. This cannot be undone.',
                confirmLabel: 'Delete',
                destructive: true,
              });
              if (!ok) return false;
              await mutate(['formulas'], () => formulasRepo.remove(db(), initial.id));
              return true;
            }
          : undefined
      }
    >
      <SegmentedControl
        accessibilityLabel="Kind"
        value={kind}
        onChange={touch(setKind)}
        options={FORMULA_KINDS.map((k) => ({ value: k, label: FORMULA_KIND_LABELS[k] }))}
      />
      <TextField label="Name" required value={name} onChangeText={touch(setName)} placeholder="Chain rule" autoFocus={!initial} maxLength={160} />
      <View style={{ gap: space[2] }}>
        <TextField
          label="Formula (LaTeX)"
          value={expression}
          onChangeText={touch(setExpression)}
          placeholder="\frac{d}{dx} f(g(x)) = f'(g(x))\, g'(x)"
          autoCapitalize="none"
          autoCorrect={false}
          multiline
          style={{ fontFamily: fontFamily.mono }}
        />
        {expression.trim() ? (
          <View style={[styles.preview, { backgroundColor: colors.raised }]} accessibilityLabel="Preview">
            <RichText text={`$$${expression.trim()}$$`} />
          </View>
        ) : null}
      </View>
      <TextField label="What it is for" value={purpose} onChangeText={touch(setPurpose)} multiline placeholder="What it tells you, in one or two sentences" />

      <View style={{ gap: space[2] }}>
        <FieldLabel label="Variables" hint="Symbol, meaning, unit" />
        {variables.map((v, i) => (
          <View key={i} style={styles.varRow}>
            <TextField label={`Symbol ${i + 1}`} value={v.symbol} onChangeText={(t) => setVar(i, { symbol: t })} placeholder="v" autoCapitalize="none" containerStyle={{ width: 84 }} />
            <TextField label="Meaning" value={v.meaning} onChangeText={(t) => setVar(i, { meaning: t })} placeholder="speed" containerStyle={{ flex: 1 }} />
            <TextField label="Unit" value={v.unit} onChangeText={(t) => setVar(i, { unit: t })} placeholder="m/s" autoCapitalize="none" containerStyle={{ width: 84 }} />
            <IconButton icon={Trash2} label={`Remove variable ${i + 1}`} onPress={() => touch(setVariables)(variables.filter((_, j) => j !== i))} style={{ marginTop: 22 }} />
          </View>
        ))}
        <Button label="Add variable" icon={Plus} size="sm" variant="ghost" onPress={() => touch(setVariables)([...variables, EMPTY_VAR])} style={{ alignSelf: 'flex-start' }} />
      </View>

      <TextField label="When it holds" value={assumptions} onChangeText={touch(setAssumptions)} multiline placeholder="Assumptions, conditions, where it fails" />
      <TextField label="Where it comes from" value={derivation} onChangeText={touch(setDerivation)} multiline placeholder="Derivation or proof sketch. $...$ for maths" />
      <TextField label="Example" value={example} onChangeText={touch(setExample)} multiline placeholder="A worked example with numbers" />
      <TextField label="Common mistakes" value={mistakes} onChangeText={touch(setMistakes)} multiline placeholder="What goes wrong, and how to avoid it" />
      <TextField label="Sources" value={sources} onChangeText={touch(setSources)} multiline placeholder="One per line: textbook and page, lecture, link" helper="Where you checked it" />
      <TextField label="Subject area" value={domain} onChangeText={touch(setDomain)} placeholder="Calculus, circuits, mechanics…" maxLength={80} />

      {courses.length ? <CoursePicker courses={courses} value={courseId} allowNone onChange={touch(setCourseId)} /> : null}
      {conceptChoices.length ? (
        <View style={{ gap: space[2] }}>
          <FieldLabel label="Concept" hint="Self-checks count as evidence for it" />
          <FilterChips
            accessibilityLabel="Concept"
            value={conceptId ?? 'none'}
            onChange={(v) => touch(setConceptId)(v === 'none' ? null : v)}
            options={[{ value: 'none', label: 'None' }, ...conceptChoices.map((c) => ({ value: c.id, label: c.name }))]}
          />
        </View>
      ) : null}
      {others.length ? (
        <View style={{ gap: space[2] }}>
          <FieldLabel label="Related entries" hint="Linked both ways" />
          <View style={styles.chips}>
            {others.map((o) => {
              const on = related.includes(o.id);
              return (
                <PressableScale
                  key={o.id}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={o.name}
                  onPress={() => touch(setRelated)(on ? related.filter((r) => r !== o.id) : [...related, o.id])}
                  style={[styles.chip, { borderColor: on ? colors.accent : colors.hairlineStrong, backgroundColor: on ? colors.accentSoft : 'transparent' }]}
                >
                  <Text variant="small" tone={on ? 'accent' : 'secondary'}>
                    {o.name}
                  </Text>
                </PressableScale>
              );
            })}
          </View>
        </View>
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  preview: { borderRadius: radius.md, padding: space[4], alignItems: 'center' },
  varRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: space[3], minHeight: 32, justifyContent: 'center' },
});
