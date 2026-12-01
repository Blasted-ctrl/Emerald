import { Tabs } from 'expo-router/tabs';

import { BottomBar } from '@/features/navigation/BottomBar';
import { DESTINATIONS } from '@/features/navigation/destinations';
import { Sidebar } from '@/features/navigation/Sidebar';
import { useLayout } from '@/hooks/useLayout';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Top-level destinations. Tablets render the tab bar as a persistent left
 * sidebar; phones render a bottom bar. Each destination keeps its own state,
 * and Android back from a destination returns to Overview.
 */
export default function TabsLayout() {
  const { isTablet } = useLayout();
  const { colors } = useTheme();
  return (
    <Tabs
      backBehavior="firstRoute"
      tabBar={(props) => (isTablet ? <Sidebar {...props} /> : <BottomBar {...props} />)}
      screenOptions={{
        headerShown: false,
        tabBarPosition: isTablet ? 'left' : 'bottom',
        animation: 'fade',
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      {DESTINATIONS.map((d) => (
        <Tabs.Screen key={d.route} name={d.route} options={{ title: d.label }} />
      ))}
    </Tabs>
  );
}
