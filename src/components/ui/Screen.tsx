import { useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLayout } from '@/hooks/useLayout';
import { useTheme } from '@/theme/ThemeProvider';
import { layout, space } from '@/theme/tokens';

import { IconButton } from './Button';
import { Text } from './Text';

export type ScreenProps = {
  title: string;
  /** Quiet line above the title (e.g. date or breadcrumb). */
  eyebrow?: string;
  subtitle?: string;
  actions?: ReactNode;
  /** Shows a back button that pops the current stack. */
  back?: boolean;
  /** Leading element in the title row (e.g. course tab). */
  leading?: ReactNode;
  children: ReactNode;
  scroll?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  /** Rendered between the header and the scrolling content (e.g. tabs). */
  toolbar?: ReactNode;
};

/**
 * Standard page: safe-area aware header with title and actions, then content
 * capped at a comfortable width with gutters that grow on larger screens.
 */
export function Screen({
  title,
  eyebrow,
  subtitle,
  actions,
  back,
  leading,
  children,
  scroll = true,
  contentStyle,
  toolbar,
}: ScreenProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { gutter, isTablet } = useLayout();
  const router = useRouter();

  const header = (
    <View
      style={[
        styles.header,
        {
          backgroundColor: colors.background,
          paddingHorizontal: gutter,
          paddingTop: insets.top + (isTablet ? space[6] : space[4]),
        },
      ]}
    >
      <View style={styles.inner}>
        {back ? (
          <IconButton
            icon={ChevronLeft}
            label="Back"
            onPress={() => router.back()}
            style={{ marginLeft: -space[2], marginBottom: space[1] }}
          />
        ) : null}
        {eyebrow ? (
          <Text variant="small" tone="muted" style={{ marginBottom: space[1] }}>
            {eyebrow}
          </Text>
        ) : null}
        <View style={styles.titleRow}>
          <View style={styles.titleBlock}>
            {leading}
            <View style={{ flexShrink: 1 }}>
              <Text variant={isTablet ? 'display' : 'heading'} accessibilityRole="header" numberOfLines={2}>
                {title}
              </Text>
              {subtitle ? (
                <Text variant="body" tone="secondary" style={{ marginTop: space[1] }}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
          </View>
          {actions ? <View style={styles.actions}>{actions}</View> : null}
        </View>
      </View>
    </View>
  );

  const body = (
    <View style={[styles.inner, styles.body, contentStyle]}>{children}</View>
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {header}
      {toolbar ? (
        <View style={{ paddingHorizontal: gutter, backgroundColor: colors.background, zIndex: 1 }}>
          <View style={styles.inner}>{toolbar}</View>
        </View>
      ) : null}
      {scroll ? (
        <ScrollView
          style={styles.root}
          contentContainerStyle={{
            paddingHorizontal: gutter,
            paddingTop: space[6],
            paddingBottom: insets.bottom + space[16],
          }}
          keyboardShouldPersistTaps="handled"
        >
          {body}
        </ScrollView>
      ) : (
        <View style={[styles.root, { paddingHorizontal: gutter, paddingTop: space[6] }]}>{body}</View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { paddingBottom: 0, zIndex: 1 },
  inner: { width: '100%', maxWidth: layout.contentMaxWidth, alignSelf: 'center' },
  body: { flex: 1 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: space[4],
    flexWrap: 'wrap',
  },
  titleBlock: { flexDirection: 'row', alignItems: 'center', gap: space[3], flexShrink: 1 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
});
