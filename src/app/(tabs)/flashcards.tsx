import { Layers } from 'lucide-react-native';

import { PlannedScreen } from '@/features/planned/PlannedScreen';

export default function FlashcardsRoute() {
  return (
    <PlannedScreen
      title="Flashcards"
      icon={Layers}
      phase={4}
      summary="Spaced repetition with the FSRS scheduler"
      capabilities={[
        'Course decks with LaTeX, images and diagrams',
        'Again, Hard, Good and Easy ratings with review history',
        'Mastery and retention tracking',
        'Turn notes, PDF excerpts and tutor answers into cards',
      ]}
    />
  );
}
