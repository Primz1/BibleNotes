import { Pressable } from 'react-native';
import { Moon, Sun } from 'lucide-react-native';

import { useSettingsStore } from '@/src/features/settings/store';
import { useTheme } from '@/src/theme/ThemeProvider';
import { scaled } from '@/src/utils/scale';

type Props = {
  /** Pixel size for the icon. Defaults to a scaled 18. */
  size?: number;
};

/** Toggle between light and dark reading themes. */
export function ThemeToggle({ size }: Props) {
  const { colors, isDark } = useTheme();
  const preference = useSettingsStore((s) => s.themePreference);
  const setThemePreference = useSettingsStore((s) => s.setThemePreference);

  const toggle = () => {
    // From auto, jump to the opposite of what's currently showing
    if (preference === 'auto') {
      setThemePreference(isDark ? 'light' : 'dark');
      return;
    }
    setThemePreference(preference === 'dark' ? 'light' : 'dark');
  };

  const Icon = isDark ? Sun : Moon;
  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode';
  const iconSize = size ?? scaled(18);

  return (
    <Pressable onPress={toggle} hitSlop={12} accessibilityLabel={label} accessibilityRole="button">
      <Icon size={iconSize} color={colors.inkMuted} strokeWidth={1.75} />
    </Pressable>
  );
}
