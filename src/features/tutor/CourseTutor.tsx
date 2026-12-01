import { useRouter } from 'expo-router';
import { BookOpenText, MessageSquare, Plus, Sparkles } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Divider, EmptyState, PressableScale, SectionHeader, Text } from '@/components/ui';
import { db } from '@/database/client';
import { tutorRepo } from '@/database/repositories/tutor';
import { useQuery } from '@/hooks/useQuery';
import { showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';
import type { ID } from '@/types/models';

import { modeInfo } from './prompts';
import { startConversation } from './TutorScreen';

/** The course workspace's AI Tutor tab: this course's conversations and study guides. */
export function CourseTutor({ courseId }: { courseId: ID }) {
  const { colors } = useTheme();
  const router = useRouter();
  const { data: conversations } = useQuery(() => tutorRepo.list(db(), { courseId }), ['conversations'], [courseId]);
  const { data: guides } = useQuery(() => tutorRepo.listGuides(db(), { courseId }), ['conversations'], [courseId]);

  const create = async () => {
    try {
      const id = await startConversation(courseId);
      router.push({ pathname: '/tutor', params: { c: id } });
    } catch (e) {
      showError(e);
    }
  };

  return (
    <View style={{ gap: space[6] }}>
      <Card>
        <SectionHeader title="Conversations" action={<Button label="New conversation" icon={Plus} size="sm" variant="primary" onPress={create} />} />
        {conversations?.length ? (
          conversations.map((c, i) => (
            <View key={c.id}>
              {i > 0 ? <Divider /> : null}
              <PressableScale accessibilityRole="button" onPress={() => router.push({ pathname: '/tutor', params: { c: c.id } })} style={styles.row}>
                <MessageSquare size={16} color={colors.textMuted} strokeWidth={1.75} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="bodyMedium" numberOfLines={1}>
                    {c.title}
                  </Text>
                  <Text variant="small" tone="muted">
                    {modeInfo(c.mode).label} · {c.messageCount} {c.messageCount === 1 ? 'message' : 'messages'}
                  </Text>
                </View>
              </PressableScale>
            </View>
          ))
        ) : conversations ? (
          <EmptyState
            compact
            icon={Sparkles}
            title="No conversations for this course"
            body="New conversations here know the course and list its PDFs and notebooks first when you attach material."
          />
        ) : null}
      </Card>
      {guides?.length ? (
        <Card>
          <SectionHeader title="Study guides" detail={String(guides.length)} />
          {guides.map((g, i) => (
            <View key={g.id}>
              {i > 0 ? <Divider /> : null}
              <PressableScale accessibilityRole="button" onPress={() => router.push(`/tutor/guide/${g.id}`)} style={styles.row}>
                <BookOpenText size={16} color={colors.textMuted} strokeWidth={1.75} />
                <Text variant="bodyMedium" numberOfLines={1} style={{ flex: 1 }}>
                  {g.title}
                </Text>
              </PressableScale>
            </View>
          ))}
        </Card>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 56, paddingVertical: space[2] },
});
