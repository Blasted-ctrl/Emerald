import { useLocalSearchParams } from 'expo-router';

import { CreateScreen } from '@/features/studio/ui/CreateScreen';

export default function StudioNewRoute() {
  const { kind, concept, course, topic } = useLocalSearchParams<{ kind?: string; concept?: string; course?: string; topic?: string }>();
  return <CreateScreen key={`${kind ?? ''}:${concept ?? ''}:${course ?? ''}`} kind={kind} conceptId={concept || undefined} courseId={course || undefined} topic={topic} />;
}
