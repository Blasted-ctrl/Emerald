import { useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CourseTab, IconButton, Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

/** Compact header for full-screen editors (notebooks, documents, split view). */
export function EditorHeader({
  title,
  subtitle,
  courseColor,
  actions,
  onBack,
  embedded,
}: {
  title: string;
  subtitle?: string;
  courseColor?: string | null;
  actions?: ReactNode;
  /** Defaults to router.back(). */
  onBack?: () => void;
  /** Inside split view: no safe-area top padding and no back button. */
  embedded?: boolean;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View
      style={[
        styles.root,
        { paddingTop: embedded ? space[2] : insets.top + space[2], borderBottomColor: colors.hairline, backgroundColor: colors.background },
      ]}
    >
      {embedded ? null : (
        <IconButton
          icon={ChevronLeft}
          label="Back"
          onPress={() => (onBack ? onBack() : router.canGoBack() ? router.back() : router.replace('/'))}
        />
      )}
      {courseColor ? <CourseTab color={courseColor} height={28} /> : null}
      <View style={styles.titles}>
        <Text variant="title" numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="mono" tone="muted" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View style={styles.actions}>{actions}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[3],
    paddingBottom: space[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  titles: { flex: 1, minWidth: 0, gap: 1, paddingLeft: space[1] },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
});
