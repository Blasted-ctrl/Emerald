import { Stack } from 'expo-router';

import { useTheme } from '@/theme/ThemeProvider';

/** Keeps the exam list under any exam screen opened from elsewhere (with `withAnchor`). */
export const unstable_settings = { initialRouteName: 'index' };

export default function PracticeExamsStack() {
  const { colors } = useTheme();
  const sheet = {
    presentation: 'transparentModal',
    animation: 'fade',
    contentStyle: { backgroundColor: 'transparent' },
  } as const;
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Screen name="[id]" />
      <Stack.Screen name="attempt/[attemptId]" options={{ gestureEnabled: false }} />
      <Stack.Screen name="results/[attemptId]" />
      <Stack.Screen name="edit" options={sheet} />
      <Stack.Screen name="question" options={sheet} />
      <Stack.Screen name="start" options={sheet} />
      <Stack.Screen name="generate" options={sheet} />
    </Stack>
  );
}
