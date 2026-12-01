import { useLocalSearchParams } from 'expo-router';

import { DocumentViewer } from '@/features/documents/DocumentViewer';

export default function DocumentRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <DocumentViewer key={id} documentId={id} />;
}
