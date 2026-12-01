import type { LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';

import { Text } from './Text';

/** Panel surface: one step above the background with a hairline edge. */
export function Card({
  children,
  style,
  padded = true,
  ...rest
}: ViewProps & { padded?: boolean; style?: StyleProp<ViewStyle> }) {
  const { colors, scheme } = useTheme();
  return (
    <View
      {...rest}
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.hairline,
          padding: padded ? space[5] : 0,
        },
        scheme === 'light' && styles.lightShadow,
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function SectionHeader({
  title,
  detail,
  action,
  style,
}: {
  title: string;
  /** Quiet meta next to the title, e.g. a count. */
  detail?: string;
  action?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.sectionHeader, style]}>
      <View style={styles.sectionTitle}>
        <Text variant="title" accessibilityRole="header">
          {title}
        </Text>
        {detail ? (
          <Text variant="mono" tone="muted" tabular>
            {detail}
          </Text>
        ) : null}
      </View>
      {action}
    </View>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
  compact,
}: {
  icon: LucideIcon;
  title: string;
  body?: string;
  action?: ReactNode;
  compact?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.empty, compact && styles.emptyCompact]}>
      <View style={[styles.emptyIcon, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
        <Icon size={iconSize.md} color={colors.textMuted} strokeWidth={iconStroke} />
      </View>
      <Text variant="bodyMedium" align="center">
        {title}
      </Text>
      {body ? (
        <Text variant="small" tone="secondary" align="center" style={styles.emptyBody}>
          {body}
        </Text>
      ) : null}
      {action ? <View style={{ marginTop: space[2] }}>{action}</View> : null}
    </View>
  );
}

export function Divider({ inset = 0 }: { inset?: number }) {
  const { colors } = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.hairline, marginLeft: inset }} />;
}

/**
 * Emerald's signature: the course colour as a narrow binder-divider tab on the
 * leading edge of anything that belongs to a course.
 */
export function CourseTab({ color, height = 28 }: { color: string; height?: number | '100%' }) {
  return <View style={{ width: 3, height, borderRadius: 2, backgroundColor: color }} />;
}

export function Dot({ color, size = 8 }: { color: string; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />;
}

/** Small key-value meta text, e.g. "3 open". */
export function Meta({ children }: { children: ReactNode }) {
  return (
    <Text variant="mono" tone="muted" tabular>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  lightShadow: {
    shadowColor: '#0B1410',
    shadowOpacity: 0.05,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 36,
    marginBottom: space[3],
    gap: space[3],
  },
  sectionTitle: { flexDirection: 'row', alignItems: 'baseline', gap: space[2], flexShrink: 1 },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: space[10],
    paddingHorizontal: space[6],
    gap: space[2],
  },
  emptyCompact: { paddingVertical: space[6] },
  emptyIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space[1],
  },
  emptyBody: { maxWidth: 380 },
});
