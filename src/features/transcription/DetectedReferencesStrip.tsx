import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { DetectedReference } from '@/src/features/transcription/detectReferences';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space } from '@/src/theme/tokens';

type Props = {
  items: DetectedReference[];
  onInsert: (item: DetectedReference) => void;
  onDismiss: (id: string) => void;
  onInsertHigh: () => void;
  onDismissAll: () => void;
};

export function DetectedReferencesStrip({
  items,
  onInsert,
  onDismiss,
  onInsertHigh,
  onDismissAll,
}: Props) {
  const { colors } = useTheme();

  if (!items.length) return null;

  const highCount = items.filter((i) => i.tier === 'high').length;

  return (
    <View
      style={[
        styles.wrap,
        { backgroundColor: colors.surfaceSunken, borderColor: colors.line },
      ]}>
      <View style={styles.header}>
        <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold, fontSize: 14 }}>
          Detected references
        </Text>
        <View style={styles.headerActions}>
          {highCount > 0 ? (
            <Pressable onPress={onInsertHigh} hitSlop={8}>
              <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium, fontSize: 12 }}>
                Insert high ({highCount})
              </Text>
            </Pressable>
          ) : null}
          <Pressable onPress={onDismissAll} hitSlop={8}>
            <Text style={{ color: colors.inkMuted, fontFamily: fonts.uiMedium, fontSize: 12 }}>
              Dismiss all
            </Text>
          </Pressable>
        </View>
      </View>

      {items.map((item) => {
        // Medium tier is exactly what this strip is for: unconfirmed suggestions.
        const soft = item.tier === 'medium';
        return (
          <View
            key={item.id}
            style={[
              styles.row,
              {
                borderColor: colors.line,
                opacity: soft ? 0.72 : 1,
              },
            ]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={styles.metaRow}>
                <Text style={{ color: colors.accent, fontFamily: fonts.uiSemiBold, fontSize: 14 }}>
                  {item.label}
                </Text>
                <Text
                  style={{
                    color: colors.inkFaint,
                    fontFamily: fonts.ui,
                    fontSize: 11,
                    marginLeft: 8,
                  }}>
                  {item.source === 'quotation' ? 'quoted' : item.source === 'carry-over' ? 'implied' : 'cited'}
                </Text>
              </View>
              <Text
                numberOfLines={2}
                style={{
                  color: colors.inkMuted,
                  fontFamily: fonts.reading,
                  fontSize: 13,
                  marginTop: 4,
                  lineHeight: 18,
                }}>
                {item.preview}
              </Text>
            </View>
            <View style={styles.actions}>
              <Pressable
                onPress={() => onInsert(item)}
                style={[styles.chip, { backgroundColor: colors.accentTint }]}>
                <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium, fontSize: 12 }}>
                  Insert
                </Text>
              </Pressable>
              <Pressable onPress={() => onDismiss(item.id)} hitSlop={6}>
                <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 12 }}>
                  Dismiss
                </Text>
              </Pressable>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginHorizontal: space[5],
    marginTop: space[3],
    marginBottom: space[2],
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space[3],
    gap: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
  },
  actions: {
    alignItems: 'flex-end',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
});
