import { useLocalSearchParams } from 'expo-router';

import { ExperimentScreen } from '@/features/lab/ExperimentScreen';

export default function LabExperimentRoute() {
  const { id, saved } = useLocalSearchParams<{ id: string; saved?: string }>();
  return <ExperimentScreen key={`${id}:${saved ?? ''}`} entryId={id} savedId={saved || undefined} />;
}
