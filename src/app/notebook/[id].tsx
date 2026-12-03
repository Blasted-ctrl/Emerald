import { useLocalSearchParams } from 'expo-router';

import { NotebookEditor } from '@/features/notebooks/NotebookEditor';

export default function NotebookRoute() {
  const { id, recall, page } = useLocalSearchParams<{ id: string; recall?: string; page?: string }>();
  // Without a page the editor reopens where the notebook was last closed.
  const parsed = page == null ? Number.NaN : Number.parseInt(page, 10);
  const initialPage = Number.isFinite(parsed) ? Math.max(0, parsed) : undefined;
  return <NotebookEditor key={id} notebookId={id} startInRecall={recall === '1'} initialPage={initialPage} />;
}
