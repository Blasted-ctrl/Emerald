import type { LucideIcon } from 'lucide-react-native';
import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';

import { PressableScale } from './Pressable';
import { Text } from './Text';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export type ButtonProps = {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  icon?: LucideIcon;
  loading?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
  /** Stretch to the container width. */
  block?: boolean;
};

export function Button({
  label,
  onPress,
  variant = 'secondary',
  size = 'md',
  icon: Icon,
  loading,
  disabled,
  accessibilityHint,
  style,
  block,
}: ButtonProps) {
  const { colors } = useTheme();
  const inactive = disabled || loading;

  const palette = {
    primary: { bg: colors.primary, bgPressed: colors.primaryPressed, fg: colors.onPrimary, border: 'transparent' },
    secondary: { bg: colors.raised, bgPressed: colors.pressed, fg: colors.text, border: colors.hairline },
    ghost: { bg: 'transparent', bgPressed: colors.raised, fg: colors.textSecondary, border: 'transparent' },
    danger: { bg: colors.dangerSoft, bgPressed: colors.dangerSoft, fg: colors.danger, border: 'transparent' },
  }[variant];

  const height = size === 'md' ? 44 : 36;

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      onPress={onPress}
      hitSlop={size === 'sm' ? 4 : 0}
      style={({ pressed }) => [
        styles.base,
        {
          height,
          paddingHorizontal: size === 'md' ? space[4] : space[3],
          backgroundColor: pressed ? palette.bgPressed : palette.bg,
          borderColor: palette.border,
          opacity: disabled ? 0.45 : 1,
          alignSelf: block ? 'stretch' : 'flex-start',
        },
        style,
      ]}
    >
      <View style={styles.content}>
        {loading ? (
          <ActivityIndicator size="small" color={palette.fg} />
        ) : Icon ? (
          <Icon size={iconSize.sm} color={palette.fg} strokeWidth={iconStroke} />
        ) : null}
        <Text variant="label" style={{ color: palette.fg }} numberOfLines={1}>
          {label}
        </Text>
      </View>
    </PressableScale>
  );
}

export type IconButtonProps = {
  icon: LucideIcon;
  /** Required: icon-only controls must be named for screen readers. */
  label: string;
  onPress?: () => void;
  tone?: 'default' | 'accent' | 'danger';
  size?: number;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  selected?: boolean;
};

export function IconButton({
  icon: Icon,
  label,
  onPress,
  tone = 'default',
  size = 40,
  disabled,
  style,
  selected,
}: IconButtonProps) {
  const { colors } = useTheme();
  const color =
    tone === 'accent' ? colors.accent : tone === 'danger' ? colors.danger : colors.textSecondary;
  const pad = Math.max(0, (48 - size) / 2);
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected: !!selected }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={pad}
      style={({ pressed }) => [
        {
          width: size,
          height: size,
          borderRadius: radius.md,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: pressed || selected ? colors.raised : 'transparent',
          opacity: disabled ? 0.4 : 1,
        },
        style,
      ]}
    >
      <Icon size={iconSize.md} color={color} strokeWidth={iconStroke} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[2],
  },
});
