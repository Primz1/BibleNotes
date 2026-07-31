import { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space, type } from '@/src/theme/tokens';

type Props = {
  visible: boolean;
  onClose: () => void;
  title: string;
  initialValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  onConfirm: (value: string) => void;
};

/**
 * Minimal text prompt sheet — soft scrim, surface card, tap outside to dismiss.
 * Use for Rename and similar short inputs (not system Alert.prompt).
 */
export function PromptSheet({
  visible,
  onClose,
  title,
  initialValue = '',
  placeholder,
  confirmLabel = 'Save',
  onConfirm,
}: Props) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    if (visible) setValue(initialValue);
  }, [visible, initialValue]);

  const submit = () => {
    onClose();
    requestAnimationFrame(() => onConfirm(value.trim()));
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable
          style={[
            styles.scrim,
            { backgroundColor: isDark ? 'rgba(0,0,0,0.45)' : 'rgba(26,22,19,0.22)' },
          ]}
          onPress={onClose}
          accessibilityLabel="Dismiss"
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderColor: colors.line,
              paddingBottom: Math.max(insets.bottom, 16) + space[3],
            },
          ]}>
          <View style={[styles.handle, { backgroundColor: colors.line }]} />
          <Text style={[styles.title, { color: colors.ink, fontFamily: fonts.uiSemiBold }]}>
            {title}
          </Text>
          <TextInput
            value={value}
            onChangeText={setValue}
            placeholder={placeholder}
            placeholderTextColor={colors.inkFaint}
            autoFocus
            selectTextOnFocus
            returnKeyType="done"
            onSubmitEditing={submit}
            style={[
              styles.input,
              {
                color: colors.ink,
                backgroundColor: colors.surfaceSunken,
                borderColor: colors.line,
                fontFamily: fonts.ui,
              },
            ]}
          />
          <Pressable
            onPress={submit}
            style={({ pressed }) => [
              styles.confirm,
              {
                backgroundColor: pressed ? colors.accentStrong : colors.accent,
              },
            ]}>
            <Text style={{ color: '#fff', fontFamily: fonts.uiMedium, fontSize: 16 }}>
              {confirmLabel}
            </Text>
          </Pressable>
          <Pressable
            onPress={onClose}
            style={({ pressed }) => [
              styles.cancel,
              {
                backgroundColor: pressed ? colors.surfaceSunken : colors.bg,
                borderColor: colors.line,
              },
            ]}>
            <Text style={{ color: colors.inkMuted, fontFamily: fonts.uiMedium, fontSize: 16 }}>
              Cancel
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  scrim: {
    ...StyleSheet.absoluteFill,
  },
  sheet: {
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space[4],
    paddingTop: space[2],
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: space[3],
    marginTop: 4,
  },
  title: {
    ...type.section,
    textAlign: 'center',
    marginBottom: space[3],
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.input,
    paddingHorizontal: space[3],
    paddingVertical: 12,
    fontSize: 16,
    marginBottom: space[3],
  },
  confirm: {
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: space[2],
  },
  cancel: {
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
  },
});
