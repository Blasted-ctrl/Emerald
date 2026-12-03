import { useRouter } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { PanelLeftClose, PanelLeftOpen, Search } from 'lucide-react-native';
import { Fragment } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandMark } from '@/components/BrandMark';
import { IconButton, PressableScale, Text } from '@/components/ui';
import { FocusIndicator } from '@/features/focus/FocusIndicator';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, layout, radius, space } from '@/theme/tokens';

import { DESTINATIONS, GROUP_LABELS, NAV_GROUPS, type Destination } from './destinations';

/** Persistent, collapsible tablet sidebar rendered as the tab navigator's tab bar. */
export function Sidebar({ state, navigateToTab, insets }: BottomTabBarProps) {
  const { colors } = useTheme();
  const router = useRouter();
  const safe = useSafeAreaInsets();
  const collapsed = useSettingsStore((s) => s.settings.sidebarCollapsed);
  const update = useSettingsStore((s) => s.update);
  const activeRoute = state.routes[state.index]?.name;
  // Short windows (a tablet in landscape) get denser rows so every destination fits without scrolling.
  const compact = useWindowDimensions().height < 880;

  const go = (d: Destination) => {
    const route = state.routes.find((r) => r.name === d.route);
    if (!route) return;
    if (route.name === activeRoute) {
      // Re-selecting a destination returns to its root, like a tab bar.
      router.navigate(d.href);
    } else {
      navigateToTab(route.key);
    }
  };

  const groups = NAV_GROUPS.map((g) => ({
    group: g,
    items: DESTINATIONS.filter((d) => d.group === g),
  })).filter((g) => g.items.length > 0);
  const settings = DESTINATIONS.find((d) => d.group === 'system')!;

  return (
    <View
      accessibilityRole="menu"
      style={[
        styles.root,
        {
          width: collapsed ? layout.sidebarCollapsedWidth : layout.sidebarWidth,
          backgroundColor: colors.chrome,
          borderRightColor: colors.hairline,
          paddingTop: Math.max(insets.top, safe.top) + space[4],
          paddingBottom: Math.max(insets.bottom, safe.bottom) + space[3],
          paddingLeft: Math.max(insets.left, safe.left) + (collapsed ? space[4] : space[3]),
          paddingRight: collapsed ? space[4] : space[3],
        },
      ]}
    >
      <View style={[styles.brandRow, collapsed && styles.centered]}>
        {collapsed ? null : (
          <View style={styles.brand}>
            <BrandMark />
            <Text variant="title" style={styles.wordmark}>
              Emerald
            </Text>
          </View>
        )}
        <IconButton
          icon={collapsed ? PanelLeftOpen : PanelLeftClose}
          label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onPress={() => update('sidebarCollapsed', !collapsed)}
          size={36}
        />
      </View>

      <NavRow
        label="Search"
        icon={Search}
        collapsed={collapsed}
        onPress={() => router.push('/search')}
        style={{ marginTop: space[4], marginBottom: space[2] }}
      />

      <ScrollView style={styles.scroll} contentContainerStyle={{ gap: 2 }} showsVerticalScrollIndicator={false}>
        {groups.map(({ group, items }) => (
          <Fragment key={group}>
            {GROUP_LABELS[group] ? (
              collapsed ? (
                <View style={[styles.groupRule, { backgroundColor: colors.hairline }]} />
              ) : (
                <Text variant="caption" tone="muted" style={[styles.groupLabel, compact && styles.groupLabelCompact]}>
                  {GROUP_LABELS[group]}
                </Text>
              )
            ) : null}
            {items.map((d) => (
              <NavRow
                key={d.route}
                label={d.label}
                icon={d.icon}
                active={d.route === activeRoute}
                collapsed={collapsed}
                onPress={() => go(d)}
                style={compact ? styles.rowCompact : undefined}
              />
            ))}
          </Fragment>
        ))}
      </ScrollView>

      <View style={styles.footer}>
        <FocusIndicator collapsed={collapsed} />
        <NavRow
          label={settings.label}
          icon={settings.icon}
          active={settings.route === activeRoute}
          collapsed={collapsed}
          onPress={() => go(settings)}
        />
      </View>
    </View>
  );
}

function NavRow({
  label,
  icon: Icon,
  active,
  collapsed,
  onPress,
  style,
}: {
  label: string;
  icon: Destination['icon'];
  active?: boolean;
  collapsed: boolean;
  onPress: () => void;
  style?: object;
}) {
  const { colors } = useTheme();
  return (
    <PressableScale
      static
      accessibilityRole="menuitem"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        collapsed && styles.rowCollapsed,
        {
          backgroundColor: active ? colors.raised : pressed ? colors.pressed : 'transparent',
          borderColor: active ? colors.hairline : 'transparent',
        },
        style,
      ]}
    >
      <Icon
        size={iconSize.md}
        color={active ? colors.accent : colors.textSecondary}
        strokeWidth={iconStroke}
      />
      {collapsed ? null : (
        <Text variant="label" tone={active ? 'primary' : 'secondary'} numberOfLines={1}>
          {label}
        </Text>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  root: { borderRightWidth: StyleSheet.hairlineWidth },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: space[2],
    minHeight: 40,
  },
  centered: { justifyContent: 'center', paddingLeft: 0 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  wordmark: { letterSpacing: 0.1 },
  scroll: { flex: 1 },
  groupLabel: { marginTop: space[4], marginBottom: 6, paddingLeft: space[3] },
  groupLabelCompact: { marginTop: space[2], marginBottom: space[1] },
  rowCompact: { minHeight: 34 },
  groupRule: { height: StyleSheet.hairlineWidth, marginVertical: space[3], marginHorizontal: space[2] },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 38,
    paddingHorizontal: space[3],
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  rowCollapsed: { justifyContent: 'center', paddingHorizontal: 0, width: 40, alignSelf: 'center' },
  footer: { gap: space[2], paddingTop: space[3] },
});
