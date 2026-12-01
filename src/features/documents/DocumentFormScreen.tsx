import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { FormSheet, Meta, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import { documentsRepo, type DocumentSummary } from '@/database/repositories/documents';
import { CoursePicker } from '@/features/courses/CoursePicker';
import { useQuery } from '@/hooks/useQuery';
import { deleteDocument } from '@/services/documents';
import { mutate } from '@/stores/dataStore';
import { confirm } from '@/stores/overlayStore';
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
      onDelete={async () => {
        const ok = await confirm({
          title: `Delete ${doc.title}?`,
          message: 'The PDF stored in Emerald and all of its annotations and bookmarks will be permanently deleted. The original file you imported from is not affected.',
          details: [`${doc.pageCount} pages, ${doc.annotatedPages} annotated`],
          confirmLabel: 'Delete document',
          destructive: true,
        });
        if (!ok) return false;
        await mutate(['documents'], () => deleteDocument(doc));
        return true;
      }}
      afterDeleteHref="/documents"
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
