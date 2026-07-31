import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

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
};

export function FolderPills({ pills, activeId, onSelect }: Props) {
  const { colors } = useTheme();

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroll}
      contentContainerStyle={styles.row}>
      {pills.map((pill) => {
        const active = pill.id === activeId;
        return (
          <Pressable
            key={pill.id}
            onPress={() => onSelect(pill.id)}
            style={[
              styles.pill,
              {
                backgroundColor: active ? colors.ink : colors.surfaceSunken,
              },
            ]}>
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
    paddingHorizontal: space[5],
    gap: space[2],
    paddingBottom: space[3],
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
