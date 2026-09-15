import { StyleSheet, View } from 'react-native';
import { Tabs } from 'expo-router';
import { BookOpen, NotebookPen, Search } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/src/components/Glass';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius } from '@/src/theme/tokens';
import { useLayoutScale } from '@/src/utils/scale';

/** Gap between the floating bar and the screen edges. */
const BAR_GUTTER = 16;
const BAR_GAP_TOP = 8;
const BAR_GAP_BOTTOM = 6;
/** Inset of the tab items inside the glass, so the selected pill clears its rim. */
const ITEM_INSET = 6;

export default function TabLayout() {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { icon } = useLayoutScale();
  // Grows with the system font scale along with the icon and label.
  const barHeight = Math.round(icon * 2.6);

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
        // Neutral selection: the accent colour is reserved for Scripture.
        tabBarActiveTintColor: colors.ink,
        tabBarInactiveTintColor: colors.inkFaint,
        tabBarActiveBackgroundColor: isDark ? colors.line : colors.surfaceSunken,
        tabBarHideOnKeyboard: true,
        // A glass capsule floating over the page ground, rather than a full-bleed
        // strip. The bar itself stays in the layout, so no screen needs extra
        // bottom padding to keep its last row clear.
        tabBarBackground: () => (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]}>
            <Glass
              style={[
                styles.capsule,
                { bottom: insets.bottom + BAR_GAP_BOTTOM, top: BAR_GAP_TOP },
              ]}
            />
          </View>
        ),
        tabBarStyle: {
          backgroundColor: 'transparent',
          borderTopWidth: 0,
          elevation: 0,
          height: barHeight + BAR_GAP_TOP + BAR_GAP_BOTTOM + insets.bottom,
          paddingTop: BAR_GAP_TOP,
          paddingBottom: insets.bottom + BAR_GAP_BOTTOM,
          paddingHorizontal: BAR_GUTTER + ITEM_INSET,
        },
        // The item's own background is square; rounding and clipping its wrapper
        // turns the selected tab's tint into a pill.
        tabBarItemStyle: {
          marginVertical: ITEM_INSET,
          marginHorizontal: 2,
          borderRadius: radius.pill,
          overflow: 'hidden',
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

const styles = StyleSheet.create({
  capsule: {
    position: 'absolute',
    left: BAR_GUTTER,
    right: BAR_GUTTER,
    borderRadius: radius.pill,
  },
});
