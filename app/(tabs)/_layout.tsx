import { StyleSheet } from 'react-native';
import { Tabs } from 'expo-router';
import { BookOpen, NotebookPen, Search } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts } from '@/src/theme/tokens';
import { useLayoutScale } from '@/src/utils/scale';

export default function TabLayout() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { icon } = useLayoutScale();

  return (
    <Tabs
      // Back returns to the tab you came from, not to Notes. React Navigation
      // defaults to 'firstRoute', which made every back gesture — from Bible,
      // from Study, from anywhere — jump to the first tab instead of undoing
      // the last move.
      backBehavior="history"
      // Honor the device's gesture bar / 3-button nav inset.
      safeAreaInsets={{ bottom: insets.bottom, top: 0, left: 0, right: 0 }}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.ink,
        tabBarInactiveTintColor: colors.inkFaint,
        tabBarHideOnKeyboard: true,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.line,
          borderTopWidth: StyleSheet.hairlineWidth,
        },
        tabBarLabelStyle: {
          fontFamily: fonts.uiMedium,
          fontSize: Math.round(11 * Math.min(icon / 24, 1.3)),
        },
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Notes',
          tabBarIcon: ({ color, size }) => (
            // Prefer the navigator's platform size, bump with system font scale when larger.
            <NotebookPen color={color} size={Math.max(size, icon)} strokeWidth={1.75} />
          ),
        }}
      />
      <Tabs.Screen
        name="bible"
        options={{
          title: 'Bible',
          tabBarIcon: ({ color, size }) => (
            <BookOpen color={color} size={Math.max(size, icon)} strokeWidth={1.75} />
          ),
        }}
      />
      <Tabs.Screen
        name="search"
        options={{
          title: 'Search',
          tabBarIcon: ({ color, size }) => (
            <Search color={color} size={Math.max(size, icon)} strokeWidth={1.75} />
          ),
        }}
      />
    </Tabs>
  );
}
