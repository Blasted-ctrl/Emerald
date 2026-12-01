import { useRouter } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { Ellipsis } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { PressableScale, Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, space } from '@/theme/tokens';

import { DESTINATIONS, PHONE_PRIMARY_ROUTES } from './destinations';

/** Phone navigation: four primary destinations plus "More". */
export function BottomBar({ state, navigateToTab, insets }: BottomTabBarProps) {
  const { colors } = useTheme();
  const router = useRouter();
  const activeRoute = state.routes[state.index]?.name ?? 'index';
  const primary = DESTINATIONS.filter((d) => PHONE_PRIMARY_ROUTES.includes(d.route));
  const moreActive = !PHONE_PRIMARY_ROUTES.includes(activeRoute);

  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.bar,
        {
          backgroundColor: colors.chrome,
          borderTopColor: colors.hairline,
          paddingBottom: insets.bottom,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      {primary.map((d) => {
        const route = state.routes.find((r) => r.name === d.route);
        const active = d.route === activeRoute;
        return (
          <Item
            key={d.route}
            label={d.label}
            icon={d.icon}
            active={active}
            onPress={() => {
              if (!route) return;
              if (active) router.navigate(d.href);
              else navigateToTab(route.key);
            }}
          />
        );
      })}
      <Item label="More" icon={Ellipsis} active={moreActive} onPress={() => router.push('/more')} />
    </View>
  );
}

function Item({
  label,
  icon: Icon,
  active,
  onPress,
}: {
  label: string;
  icon: (typeof DESTINATIONS)[number]['icon'];
  active: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={styles.item}
    >
      <Icon size={iconSize.md} color={active ? colors.accent : colors.textMuted} strokeWidth={iconStroke} />
      <Text variant="caption" tone={active ? 'primary' : 'muted'} numberOfLines={1}>
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 56, paddingTop: space[1] },
});
