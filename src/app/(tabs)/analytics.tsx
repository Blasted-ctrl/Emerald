import { ChartColumn } from 'lucide-react-native';

import { PlannedScreen } from '@/features/planned/PlannedScreen';

export default function AnalyticsRoute() {
  return (
    <PlannedScreen
      title="Analytics"
      icon={ChartColumn}
      phase={5}
      summary="Charts built only from activity you actually recorded"
      capabilities={[
        'Daily, weekly and monthly study hours, and time per course',
        'Consistency, goal completion and upcoming workload',
        'Flashcard retention and practice exam scores',
        'Strong and weak topics',
      ]}
      status="Study sessions are already being recorded from Focus mode. The weekly chart on Overview uses them."
    />
  );
}
