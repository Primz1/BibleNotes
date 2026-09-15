import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { Glass } from '@/src/components/Glass';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space, type } from '@/src/theme/tokens';

export type Pill = {
  id: string;
  label: string;
};

type Props = {
  pills: Pill[];
  activeId: string;
  onSelect: (id: string) => void;
  style?: StyleProp<ViewStyle>;
};

export function FolderPills({ pills, activeId, onSelect, style }: Props) {
  const { colors } = useTheme();

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[styles.scroll, style]}
      contentContainerStyle={styles.row}>
      {pills.map((pill) => {
        const active = pill.id === activeId;
        return (
          <Pressable
            key={pill.id}
            onPress={() => onSelect(pill.id)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}>
            <Glass tone={active ? 'ink' : 'neutral'} style={styles.pill}>
              <Text
                style={[
                  styles.label,
                  {
                    color: active ? colors.bg : colors.inkMuted,
                    fontFamily: fonts.uiMedium,
                  },
                ]}>
                {pill.label}
              </Text>
            </Glass>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // Without this the row expands to fill the column and stretches each pill.
  scroll: { flexGrow: 0 },
  row: {
    alignItems: 'center',
    paddingLeft: space[5],
    paddingRight: space[3],
    gap: space[2],
    // Symmetric, so anything beside the row centres on the pills. Also room
    // for their drop shadow, which the scroll view would otherwise clip.
    paddingVertical: space[1],
  },
  pill: {
    paddingHorizontal: space[4],
    paddingVertical: space[2],
    borderRadius: radius.pill,
  },
  label: {
    ...type.label,
  },
});
