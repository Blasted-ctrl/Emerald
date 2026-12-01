import { NotebookPen } from 'lucide-react-native';

import { PlannedScreen } from '@/features/planned/PlannedScreen';

export default function NotebooksRoute() {
  return (
    <PlannedScreen
      title="Notebooks"
      icon={NotebookPen}
      phase={2}
      summary="Handwritten notes stored as editable vector strokes"
      capabilities={[
        'Pen, pencil and highlighter with pressure from the S Pen where the device reports it',
        'Stroke and partial erasers, lasso selection, move and resize',
        'Blank, lined, grid, dotted, engineering, Cornell and isometric paper',
        'Multi-page notebooks with reordering, duplication and autosave',
        'PDF export',
      ]}
    />
  );
}
