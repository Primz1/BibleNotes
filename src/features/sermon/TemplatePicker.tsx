import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  SERMON_TEMPLATES,
  type SermonTemplateId,
} from '@/src/features/sermon/templates';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space, type } from '@/src/theme/tokens';

type Props = {
  visible: boolean;
  onClose: () => void;
  onSelect: (id: SermonTemplateId) => void;
};

export function TemplatePicker({ visible, onClose, onSelect }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable
        style={[styles.backdrop, { paddingTop: insets.top + space[3] }]}
        onPress={onClose}>
        <Pressable
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderColor: colors.line,
              paddingBottom: Math.max(insets.bottom, 20) + space[5],
            },
          ]}
          onPress={(e) => e.stopPropagation()}>
          <Text style={[styles.title, { color: colors.ink, fontFamily: fonts.uiSemiBold }]}>
            Start from a template
          </Text>
          {SERMON_TEMPLATES.map((t) => (
            <Pressable
              key={t.id}
              onPress={() => {
                onSelect(t.id);
                onClose();
              }}
              style={[styles.row, { borderBottomColor: colors.line }]}>
              <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold, fontSize: 15 }}>
                {t.name}
              </Text>
              <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, marginTop: 2, fontSize: 13 }}>
                {t.description}
              </Text>
            </Pressable>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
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
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space[5],
    paddingTop: space[5],
  },
  title: {
    ...type.section,
    marginBottom: space[3],
  },
  row: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.card,
  },
});
