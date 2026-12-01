import { FileText } from 'lucide-react-native';

import { PlannedScreen } from '@/features/planned/PlannedScreen';

export default function DocumentsRoute() {
  return (
    <PlannedScreen
      title="Documents"
      icon={FileText}
      phase={2}
      summary="Lecture PDFs with annotations stored separately from the original"
      capabilities={[
        'Import PDFs from the Android file picker',
        'Lazy page rendering, continuous scrolling, pinch to zoom and thumbnails',
        'Handwritten, highlight and text annotations in page-relative coordinates',
        'Bookmarks, search when the PDF has text, annotated export',
        'Split view with a notebook or the AI tutor',
      ]}
    />
  );
}
