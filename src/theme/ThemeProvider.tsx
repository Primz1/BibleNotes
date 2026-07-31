import {
  createContext,
  useContext,
  useMemo,
  type ReactNode,
} from 'react';
import { useColorScheme as useSystemScheme } from 'react-native';

import { useSettingsStore } from '@/src/features/settings/store';
import { dark, fonts, light, type ThemeColors } from '@/src/theme/tokens';

type ThemeContextValue = {
  colors: ThemeColors;
  isDark: boolean;
  fonts: typeof fonts;
};

const ThemeContext = createContext<ThemeContextValue>({
  colors: light,
  isDark: false,
  fonts,
});

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const system = useSystemScheme();
  const preference = useSettingsStore((s) => s.themePreference);

  const isDark =
    preference === 'dark' || (preference === 'auto' && system === 'dark');

  const value = useMemo(
    () => ({
      colors: isDark ? dark : light,
      isDark,
      fonts,
    }),
    [isDark]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
