import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { DateTimeField, FieldLabel, FormSheet, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import {
  PORTFOLIO_KIND_LABELS,
  PORTFOLIO_KINDS,
  portfolioRepo,
  validatePortfolio,
  type PortfolioEntry,
  type PortfolioInput,
  type PortfolioKind,
} from '@/database/repositories/portfolio';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { FilterChips } from '@/features/flashcards/FilterChips';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showToast } from '@/stores/overlayStore';
import { space } from '@/theme/tokens';
import type { Course } from '@/types/models';

type Params = {
  id?: string;
  kind?: string;
  title?: string;
  body?: string;
  occurredAt?: string;
  sourceKind?: string;
  sourceId?: string;
  courseId?: string;
  conceptId?: string;
};

type Loaded = { courses: Course[]; collections: string[]; entry: PortfolioEntry | null };

async function load(id: string | undefined): Promise<Loaded> {
  const [courses, collections, entry] = await Promise.all([
    coursesRepo.list(db()),
    portfolioRepo.collections(db()),
    id ? portfolioRepo.get(db(), id) : Promise.resolve(null),
  ]);
  return { courses, collections, entry };
}

/** Prefill from a kept milestone, or a blank entry dated now. */
function startFrom(params: Params, entry: PortfolioEntry | null): PortfolioInput {
  if (entry) return entry;
  const at = Number(params.occurredAt);
  return {
    kind: (PORTFOLIO_KINDS as readonly string[]).includes(params.kind ?? '') ? (params.kind as PortfolioKind) : 'solution',
    title: params.title ?? '',
    body: params.body ?? '',
    collection: '',
    courseId: params.courseId ?? null,
    conceptId: params.conceptId ?? null,
    occurredAt: Number.isFinite(at) && at > 0 ? at : Date.now(),
    sourceKind: params.sourceKind ?? null,
    sourceId: params.sourceId ?? null,
  };
}

export function PortfolioFormScreen() {
  const params = useLocalSearchParams<Params>();
  const data = useQuery(() => load(params.id), [], [params.id]);
  if (data.loading) return null;
  if (!data.data || (params.id && !data.data.entry)) {
    return (
      <FormSheet title="Portfolio" saveLabel="Close" onSave={() => undefined}>
        <Text tone="secondary">{data.error ? data.error.message : 'This entry no longer exists.'}</Text>
      </FormSheet>
    );
  }
  const d = data.data;
  return <PortfolioForm key={d.entry?.id ?? 'new'} courses={d.courses} collections={d.collections} initial={d.entry} start={startFrom(params, d.entry)} />;
}

function PortfolioForm({ courses, collections, initial, start }: { courses: Course[]; collections: string[]; initial: PortfolioEntry | null; start: PortfolioInput }) {
  const [kind, setKind] = useState<PortfolioKind>(start.kind);
  const [title, setTitle] = useState(start.title);
  const [body, setBody] = useState(start.body);
  const [collection, setCollection] = useState(start.collection);
  const [courseId, setCourseId] = useState<string | null>(start.courseId);
  const [occurredAt, setOccurredAt] = useState<number | null>(start.occurredAt);
  const [dirty, setDirty] = useState(false);

  const touch =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      setDirty(true);
    };

  const input: PortfolioInput = {
    kind,
    title,
    body,
    collection,
    courseId,
    conceptId: start.conceptId,
    occurredAt: occurredAt ?? start.occurredAt,
    sourceKind: start.sourceKind ?? null,
    sourceId: start.sourceId ?? null,
  };
  const problem = validatePortfolio(input);

  const save = async () => {
    await mutate(['portfolio'], async () => {
      if (initial) await portfolioRepo.update(db(), initial.id, input);
      else {
        await portfolioRepo.create(db(), input);
        showToast({ message: 'Kept in your portfolio' });
      }
    });
  };

  const suggestions = collections.filter((c) => c !== collection.trim()).slice(0, 8);

  return (
    <FormSheet
      title={initial ? 'Portfolio entry' : start.sourceId ? 'Keep this milestone' : 'Add to portfolio'}
      saveLabel={initial ? 'Save' : 'Keep'}
      onSave={save}
      canSave={!problem}
      dirty={dirty || (!initial && !!start.sourceId)}
      onDelete={
        initial
          ? async () => {
              const ok = await confirm({
                title: 'Remove this entry?',
                message: initial.sourceId
                  ? 'It leaves the portfolio and goes back to the suggestions. The record it came from is not touched.'
                  : 'The entry is deleted from this device.',
                confirmLabel: 'Remove',
                destructive: true,
              });
              if (!ok) return false;
              await mutate(['portfolio'], () => portfolioRepo.remove(db(), initial.id));
              return true;
            }
          : undefined
      }
    >
      <View style={{ gap: space[2] }}>
        <FieldLabel label="Kind" />
        <FilterChips accessibilityLabel="Kind" value={kind} onChange={touch(setKind)} options={PORTFOLIO_KINDS.map((k) => ({ value: k, label: PORTFOLIO_KIND_LABELS[k] }))} />
      </View>
      <TextField label="Title" required value={title} onChangeText={touch(setTitle)} placeholder="What it is, in a line" />
      <TextField
        label="What you did"
        value={body}
        onChangeText={touch(setBody)}
        multiline
        placeholder="The problem, your approach, what made it hard and what you learned. LaTeX between $ signs is kept as written."
      />
      <DateTimeField label="When" mode="date" value={occurredAt} onChange={touch(setOccurredAt)} allowClear={false} />
      <CoursePicker courses={courses} value={courseId} onChange={touch(setCourseId)} allowNone />
      <View style={{ gap: space[2] }}>
        <TextField label="Collection" value={collection} onChangeText={touch(setCollection)} placeholder="Optional, e.g. Applications, Third year project" />
        {suggestions.length ? (
          <FilterChips
            accessibilityLabel="Existing collections"
            value=""
            onChange={touch(setCollection)}
            options={suggestions.map((c) => ({ value: c, label: c }))}
          />
        ) : null}
      </View>
    </FormSheet>
  );
}
