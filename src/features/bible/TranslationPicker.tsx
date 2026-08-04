import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TRANSLATIONS, type TranslationInfo } from '@/src/features/bible/translations';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space } from '@/src/theme/tokens';

type Props = {
  visible: boolean;
  currentId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
};

export function TranslationPicker({ visible, currentId, onSelect, onClose }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        style={[styles.backdrop, { paddingTop: insets.top + space[3] }]}
        onPress={onClose}>
        <Pressable
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              paddingBottom: Math.max(insets.bottom, 20) + space[4],
            },
          ]}
          onPress={(e) => e.stopPropagation()}>
          <Text style={[styles.title, { color: colors.ink, fontFamily: fonts.uiSemiBold }]}>
            Translation
          </Text>
          <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 12, marginBottom: 8 }}>
            Public-domain texts only
          </Text>
          {TRANSLATIONS.map((t) => (
            <TranslationRow
              key={t.id}
              info={t}
              active={t.id === currentId}
              onPress={() => {
                onSelect(t.id);
                onClose();
              }}
            />
          ))}
          <Pressable onPress={onClose} style={styles.cancel}>
            <Text style={{ color: colors.inkMuted, fontFamily: fonts.uiMedium }}>Cancel</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function TranslationRow({
  info,
  active,
  onPress,
}: {
  info: TranslationInfo;
  active: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={[
        styles.row,
        {
          borderColor: active ? colors.accent : colors.line,
          backgroundColor: active ? colors.accentTint : colors.surfaceSunken,
        },
      ]}>
      <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold }}>{info.shortName}</Text>
      <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, fontSize: 13, marginTop: 2 }}>
        {info.name}
      </Text>
      <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 12, marginTop: 2 }}>
        {info.blurb}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(26,22,19,0.22)',
  },
  sheet: {
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingHorizontal: space[5],
    paddingTop: space[5],
    gap: 8,
  },
  title: { fontSize: 18 },
  row: {
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  cancel: {
    alignItems: 'center',
    paddingVertical: 14,
    marginTop: 4,
  },
});
