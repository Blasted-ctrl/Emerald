import { useRouter } from 'expo-router';
import { useEffect } from 'react';

import { DashboardScreen } from '@/features/dashboard/DashboardScreen';
import { useSettingsStore } from '@/stores/settingsStore';

/** The start screen setting applies once per launch, so Home stays reachable afterwards. */
let startHandled = false;

export default function HomeRoute() {
  const router = useRouter();
  useEffect(() => {
    if (startHandled) return;
    startHandled = true;
    if (useSettingsStore.getState().settings.startScreen === 'notes') router.navigate('/notebooks');
  }, [router]);
  return <DashboardScreen />;
}
