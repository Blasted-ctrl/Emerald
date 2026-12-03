import { useLocalSearchParams } from 'expo-router';

import { ArtifactScreen } from '@/features/studio/ui/ArtifactScreen';

export default function StudioItemRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ArtifactScreen key={id} id={id} />;
}
