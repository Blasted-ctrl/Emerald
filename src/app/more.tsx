import { useRouter } from 'expo-router';
import { Search, X } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton, PressableScale, Text } from '@/components/ui';
import { DESTINATIONS, PHONE_PRIMARY_ROUTES } from '@/features/navigation/destinations';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';
import { closeModal } from '@/utils/navigation';

/** Phone-only sheet listing destinations that do not fit the bottom bar. */
export default function MoreSheet() {
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const rest = DESTINATIONS.filter((d) => !PHONE_PRIMARY_ROUTES.includes(d.route));

  const go = (href: string) => {
    closeModal(router);
    requestAnimationFrame(() => router.navigate(href as never));
  };

  return (
    <Animated.View entering={FadeIn.duration(160)} style={[styles.scrim, { backgroundColor: colors.scrim }]}>
      <Pressable accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={() => closeModal(router)} accessibilityLabel="Close menu" />
      <Animated.View
        entering={SlideInDown.duration(260)}
        style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.hairlineStrong, paddingBottom: insets.bottom + space[3] }]}
      >
        <View style={styles.head}>
          <Text variant="title">More</Text>
          <IconButton icon={X} label="Close" onPress={() => closeModal(router)} />
        </View>
        {[{ label: 'Search', icon: Search, href: '/search' }, ...rest.map((d) => ({ label: d.label, icon: d.icon, href: d.href }))].map((item) => (
          <PressableScale
            key={item.href}
            static
            accessibilityRole="button"
            accessibilityLabel={item.label}
            onPress={() => (item.href === '/search' ? (closeModal(router), requestAnimationFrame(() => router.push('/search'))) : go(item.href))}
            style={({ pressed }) => [styles.item, { backgroundColor: pressed ? colors.raised : 'transparent' }]}
          >
            <item.icon size={iconSize.md} color={colors.textSecondary} strokeWidth={iconStroke} />
            <Text variant="body">{item.label}</Text>
          </PressableScale>
        ))}
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space[3],
    paddingTop: space[2],
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: space[3] },
  item: { flexDirection: 'row', alignItems: 'center', gap: space[4], minHeight: 52, paddingHorizontal: space[3], borderRadius: radius.md },
});
