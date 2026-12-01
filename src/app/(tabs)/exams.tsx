import { ClipboardCheck } from 'lucide-react-native';

import { PlannedScreen } from '@/features/planned/PlannedScreen';

export default function PracticeExamsRoute() {
  return (
    <PlannedScreen
      title="Practice exams"
      icon={ClipboardCheck}
      phase={4}
      summary="Timed and untimed practice with deterministic grading where possible"
      capabilities={[
        'Multiple choice, true or false, short answer, maths, handwritten and code questions',
        'Exam simulation that hides answers until you submit',
        'Answer keys with worked explanations, history and retakes',
        'AI grading for open answers with visible reasoning and manual override',
        'Weak-topic tracking from your results',
      ]}
    />
  );
}
