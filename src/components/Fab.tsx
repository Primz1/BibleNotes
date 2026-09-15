import { Pressable, StyleSheet } from 'react-native';
import { Plus } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/src/components/Glass';
import { useTheme } from '@/src/theme/ThemeProvider';
import { useLayoutScale } from '@/src/utils/scale';

type Props = {
  onPress: () => void;
  onLongPress?: () => void;
};

export function Fab({ onPress, onLongPress }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { fab } = useLayoutScale();
  // Sit above the native tab bar + system nav/gesture inset.
  const bottom = Math.max(insets.bottom, 12) + 56;

  return (
    <Glass
      interactive
      // Notes scroll underneath, so the glass needs enough fill to keep the + legible.
      overContent
      style={[styles.fab, { width: fab, height: fab, borderRadius: fab / 2, right: 20, bottom }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="New note"
        onPress={onPress}
        onLongPress={onLongPress}
        style={({ pressed }) => [styles.hit, { opacity: pressed ? 0.6 : 1 }]}>
        <Plus color={colors.ink} size={Math.round(fab * 0.42)} strokeWidth={2} />
      </Pressable>
    </Glass>
  );
}

const styles = StyleSheet.create({
  fab: {
    position: 'absolute',
  },
  hit: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
