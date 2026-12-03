import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  useFonts,
} from '@expo-google-fonts/inter';
import { JetBrainsMono_400Regular, JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Button, OverlayHost, Text } from '@/components/ui';
import { db, openDatabase } from '@/database/client';
import { installPreviewSeed } from '@/dev/previewSeed';
import { studioRepo } from '@/database/repositories/studio';
import { suggestionsRepo } from '@/database/repositories/suggestions';
import { tutorRepo } from '@/database/repositories/tutor';
import { AutoBackupSync } from '@/features/backup/AutoBackupSync';
import { RemindersSync } from '@/features/calendar/RemindersSync';
import { FocusTicker } from '@/features/focus/FocusTicker';
import { ProgressSync } from '@/features/progress/ProgressSync';
import { KeyboardShortcuts } from '@/features/search/KeyboardShortcuts';
import { useSourcePrefs } from '@/features/sources/prefs';
import { useAiConnection } from '@/services/ai/connection';
import { recoverInterruptedRestoreAtStartup } from '@/services/backup';
import { startBackgroundJobs } from '@/services/jobs/background';
import { configureNotifications } from '@/services/notifications';
import { useReminderPrefs } from '@/services/reminders';
import { loadSkia } from '@/services/skiaLoader';
import { useFocusStore } from '@/stores/focusStore';
import { useSessionPlanStore } from '@/stores/sessionPlanStore';
import { useInkSettings } from '@/stores/inkSettingsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { ThemeProvider, useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => undefined);
installPreviewSeed();

type BootState = { status: 'loading' } | { status: 'ready' } | { status: 'error'; message: string };

/** Opens the database (running migrations), then restores settings and any running focus session. */
async function bootApp(): Promise<BootState> {
  try {
    await loadSkia();
    // Finishes or rolls back a restore that was interrupted by the app closing.
    await recoverInterruptedRestoreAtStartup();
    await openDatabase();
    await useSettingsStore.getState().load();
    await useInkSettings.getState().load();
    await useAiConnection.getState().load();
    await useReminderPrefs.getState().load();
    await tutorRepo.recoverInterrupted(db());
    await studioRepo.recoverInterrupted(db());
    await suggestionsRepo.recoverInterrupted(db());
    await useSourcePrefs.getState().load();
    await useFocusStore.getState().restore();
    await useSessionPlanStore.getState().restore();
    configureNotifications().catch(() => undefined);
    // Indexing and opt-in AI work run in the background queue; never block the start.
    startBackgroundJobs().catch(() => undefined);
    return { status: 'ready' };
  } catch (e) {
    return { status: 'error', message: e instanceof Error ? e.message : String(e) };
  }
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    JetBrainsMono_400Regular,
    JetBrainsMono_500Medium,
  });
  const [boot, setBoot] = useState<BootState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    bootApp().then((state) => {
      if (!cancelled) setBoot(state);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const retry = useCallback(() => {
    setBoot({ status: 'loading' });
    bootApp().then(setBoot);
  }, []);

  const ready = (fontsLoaded || !!fontError) && boot.status !== 'loading';
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  return (
    <GestureHandlerRootView style={styles.fill}>
      <SafeAreaProvider>
        <ThemeProvider>
          {!ready ? (
            <Loading />
          ) : boot.status === 'error' ? (
            <BootError message={boot.message} onRetry={retry} />
          ) : (
            <>
              <AppStack />
              <FocusTicker />
              <RemindersSync />
              <ProgressSync />
              <AutoBackupSync />
              <KeyboardShortcuts />
              <OverlayHost />
            </>
          )}
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function AppStack() {
  const { colors, scheme } = useTheme();
  const modal = {
    presentation: 'transparentModal',
    animation: 'fade',
    contentStyle: { backgroundColor: 'transparent' },
  } as const;
  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
          animation: 'fade',
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="course-form" options={modal} />
        <Stack.Screen name="assignment-form" options={modal} />
        <Stack.Screen name="exam-form" options={modal} />
        <Stack.Screen name="event-form" options={modal} />
        <Stack.Screen name="session-form" options={modal} />
        <Stack.Screen name="notebook-form" options={modal} />
        <Stack.Screen name="document-form" options={modal} />
        <Stack.Screen name="concept-form" options={modal} />
        <Stack.Screen name="formula-form" options={modal} />
        <Stack.Screen name="stuck" options={modal} />
        <Stack.Screen name="verify" options={modal} />
        <Stack.Screen name="portfolio-form" options={modal} />
        <Stack.Screen name="workspace-form" options={modal} />
        <Stack.Screen name="observation-form" options={modal} />
        <Stack.Screen name="concept-edge-form" options={modal} />
        <Stack.Screen name="evidence-form" options={modal} />
        <Stack.Screen name="mistake-form" options={modal} />
        <Stack.Screen name="exam-prep-form" options={modal} />
        <Stack.Screen name="blueprint-form" options={modal} />
        <Stack.Screen name="search" options={modal} />
        <Stack.Screen name="more" options={modal} />
        <Stack.Screen name="ask" options={{ animation: 'slide_from_right', contentStyle: { backgroundColor: colors.background } }} />
        <Stack.Screen name="notebook/[id]" options={{ animation: 'slide_from_right', contentStyle: { backgroundColor: colors.chrome } }} />
        <Stack.Screen name="document/[id]" options={{ animation: 'slide_from_right', contentStyle: { backgroundColor: colors.chrome } }} />
        <Stack.Screen name="card-drafts" options={{ animation: 'slide_from_bottom', contentStyle: { backgroundColor: colors.background } }} />
        <Stack.Screen name="split"options={{ animation: 'fade', contentStyle: { backgroundColor: colors.chrome } }} />
      </Stack>
    </>
  );
}

function Loading() {
  const { colors } = useTheme();
  return (
    <View style={[styles.center, { backgroundColor: colors.background }]}>
      <ActivityIndicator color={colors.primary} />
    </View>
  );
}

function BootError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.center, { backgroundColor: colors.background, gap: space[3], padding: space[8] }]}>
      <Text variant="title">Emerald could not open its database</Text>
      <Text variant="body" tone="secondary" align="center" style={{ maxWidth: 480 }}>
        Your data has not been changed. {message}
      </Text>
      <Button label="Try again" variant="primary" onPress={onRetry} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
