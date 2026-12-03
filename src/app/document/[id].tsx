import { useLocalSearchParams } from 'expo-router';

import { DocumentViewer } from '@/features/documents/DocumentViewer';

export default function DocumentRoute() {
  const { id, page } = useLocalSearchParams<{ id: string; page?: string }>();
  // A 0-based page from a note link; without one the viewer opens at the last page read.
  const parsed = page == null ? Number.NaN : Number.parseInt(page, 10);
  const initialPage = Number.isFinite(parsed) ? Math.max(0, parsed) : undefined;
  return <DocumentViewer key={id} documentId={id} initialPage={initialPage} />;
}
