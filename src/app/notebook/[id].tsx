import { useLocalSearchParams } from 'expo-router';

import { NotebookEditor } from '@/features/notebooks/NotebookEditor';

export default function NotebookRoute() {
  const { id, recall, page } = useLocalSearchParams<{ id: string; recall?: string; page?: string }>();
  const initialPage = Math.max(0, Number.parseInt(page ?? '0', 10) || 0);
  return <NotebookEditor key={id} notebookId={id} startInRecall={recall === '1'} initialPage={initialPage} />;
}
