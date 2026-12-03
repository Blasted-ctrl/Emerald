import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { FormSheet, Meta, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import { documentsRepo, type DocumentSummary } from '@/database/repositories/documents';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { trashItems } from '@/features/notebooks/library/actions';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import type { Course } from '@/types/models';

import { formatBytes } from './DocumentsScreen';

export function DocumentFormScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const courses = useQuery(() => coursesRepo.list(db()), ['courses']);
  const doc = useQuery(() => documentsRepo.get(db(), id), [], [id]);
  if (courses.loading || doc.loading) return null;
  if (!doc.data) {
    return (
      <FormSheet title="Document not found" saveLabel="Close" onSave={() => undefined}>
        <Text tone="secondary">This document no longer exists.</Text>
      </FormSheet>
    );
  }
  return <DocumentForm doc={doc.data} courses={courses.data ?? []} />;
}

function DocumentForm({ doc, courses }: { doc: DocumentSummary; courses: Course[] }) {
  const [title, setTitle] = useState(doc.title);
  const [courseId, setCourseId] = useState<string | null>(doc.courseId);
  const [dirty, setDirty] = useState(false);
  return (
    <FormSheet
      title="Document details"
      onSave={() => mutate(['documents'], () => documentsRepo.update(db(), doc.id, { title, courseId }))}
      canSave={title.trim().length > 0}
      dirty={dirty}
      deleteLabel="Move to trash"
      // Reversible: the toast offers Undo, and the trash in Notes can restore it later.
      onDelete={() => trashItems([{ kind: 'document', id: doc.id }])}
      afterDeleteHref="/notebooks"
    >
      <TextField
        label="Title"
        required
        value={title}
        onChangeText={(v) => {
          setTitle(v);
          setDirty(true);
        }}
      />
      <CoursePicker
        courses={courses}
        value={courseId}
        allowNone
        onChange={(v) => {
          setCourseId(v);
          setDirty(true);
        }}
      />
      <Meta>
        {doc.fileName} · {doc.pageCount} pages · {formatBytes(doc.sizeBytes)}
      </Meta>
    </FormSheet>
  );
}
