import { useLocalSearchParams } from 'expo-router';

import { CodeScreen } from '@/features/code/CodeScreen';

export default function LabCodeRoute() {
  const { snippet } = useLocalSearchParams<{ snippet?: string }>();
  return <CodeScreen snippetId={snippet || undefined} />;
}
