import { useLocalSearchParams } from 'expo-router';

import { LessonEditorScreen } from '@/features/lessons/LessonEditorScreen';

export default function LessonEditRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <LessonEditorScreen key={id ?? 'new'} lessonId={id || undefined} />;
}
