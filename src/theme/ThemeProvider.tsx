import * as SystemUI from 'expo-system-ui';
import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { useSetting } from '@/stores/settingsStore';

import { darkPalette, darkPaletteFor, lightPaletteFor, type Palette } from './colors';

type ThemeValue = {
  colors: Palette;
  scheme: 'light' | 'dark';
};

const ThemeContext = createContext<ThemeValue>({ colors: darkPalette, scheme: 'dark' });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const preference = useSetting('themePreference');
  const accent = useSetting('accent');
  const system = useColorScheme();
  const scheme: 'light' | 'dark' =
    preference === 'system' ? (system === 'light' ? 'light' : 'dark') : preference;

  const value = useMemo<ThemeValue>(
    () => ({ scheme, colors: scheme === 'dark' ? darkPaletteFor(accent) : lightPaletteFor(accent) }),
    [scheme, accent],
  );

  useEffect(() => {
    // Root view colour shows during transitions and behind the keyboard.
    SystemUI.setBackgroundColorAsync(value.colors.background).catch(() => undefined);
  }, [value.colors.background]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  return useContext(ThemeContext);
}
