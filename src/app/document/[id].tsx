import { useLocalSearchParams } from 'expo-router';

import { DocumentViewer } from '@/features/documents/DocumentViewer';

export default function DocumentRoute() {
  const { id, page } = useLocalSearchParams<{ id: string; page?: string }>();
  // A citation opens the cited page; otherwise reading continues where it stopped.
  const parsed = page === undefined ? Number.NaN : Number.parseInt(page, 10);
  const initialPage = Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
  return <DocumentViewer key={id} documentId={id} initialPage={initialPage} />;
}
