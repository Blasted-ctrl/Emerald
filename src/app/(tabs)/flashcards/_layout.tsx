import { Stack } from 'expo-router';

import { useTheme } from '@/theme/ThemeProvider';

// Deep links into the stack (e.g. drafts opened from the tutor) keep the deck list underneath.
export const unstable_settings = { initialRouteName: 'index' };

export default function FlashcardsStack() {
  const { colors } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Screen
        name="deck-form"
        options={{ presentation: 'transparentModal', animation: 'fade', contentStyle: { backgroundColor: 'transparent' } }}
      />
      <Stack.Screen name="study" options={{ animation: 'fade' }} />
    </Stack>
  );
}
