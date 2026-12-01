import { Sparkles } from 'lucide-react-native';

import { PlannedScreen } from '@/features/planned/PlannedScreen';

export default function TutorRoute() {
  return (
    <PlannedScreen
      title="AI Tutor"
      icon={Sparkles}
      phase={3}
      summary="Course-aware tutoring through a private backend that holds the API key"
      capabilities={[
        'Explain, Teach, Guide me, Quiz me, Check my work, Exam prep and Summarize modes',
        'Streaming answers with Markdown, LaTeX, code and tables',
        'Choose exactly which documents and pages are sent, with a clear notice before sending',
        'Page references only when the source provides them',
        'Conversation history, retry, stop and usage tracking',
      ]}
    />
  );
}
