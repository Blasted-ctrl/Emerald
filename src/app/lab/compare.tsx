import { useLocalSearchParams } from 'expo-router';

import { CompareScreen } from '@/features/lab/CompareScreen';

export default function LabCompareRoute() {
  const { a, b } = useLocalSearchParams<{ a: string; b: string }>();
  return <CompareScreen key={`${a}:${b}`} a={a} b={b} />;
}
