import { Pressable, StyleSheet } from 'react-native';
import { Plus } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/src/theme/ThemeProvider';
import { radius, shadow } from '@/src/theme/tokens';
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
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="New note"
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        styles.fab,
        shadow.floating,
        {
          width: fab,
          height: fab,
          borderRadius: fab / 2,
          right: 20,
          bottom,
          backgroundColor: colors.ink,
          opacity: pressed ? 0.85 : 1,
        },
      ]}>
      <Plus color={colors.bg} size={Math.round(fab * 0.42)} strokeWidth={2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fab: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
