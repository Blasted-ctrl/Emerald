import { Stack } from 'expo-router';

import { useTheme } from '@/theme/ThemeProvider';

export default function CoursesStack() {
  const { colors } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
        contentStyle: { backgroundColor: colors.background },
      }}
    />
  );
}
