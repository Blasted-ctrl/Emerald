import { useLocalSearchParams } from 'expo-router';

import { NotebookEditor } from '@/features/notebooks/NotebookEditor';

export default function NotebookRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <NotebookEditor key={id} notebookId={id} />;
}
