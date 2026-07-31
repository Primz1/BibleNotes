import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space, type } from '@/src/theme/tokens';

export type ActionSheetItem = {
  label: string;
  onPress: () => void;
  /** Accent/destructive text (delete). */
  destructive?: boolean;
  /** Muted secondary row. */
  muted?: boolean;
};

type Props = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  message?: string;
  actions: ActionSheetItem[];
};

/**
 * Minimal bottom sheet — soft scrim, surface card, tap outside to dismiss.
 * Replaces system Alert menus (grey Android dialogs).
 */
export function ActionSheet({ visible, onClose, title, message, actions }: Props) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();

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
          ]}
          pointerEvents="box-none">
          <View style={[styles.handle, { backgroundColor: colors.line }]} />
          {title ? (
            <Text style={[styles.title, { color: colors.ink, fontFamily: fonts.uiSemiBold }]}>
              {title}
            </Text>
          ) : null}
          {message ? (
            <Text
              style={[
                styles.message,
                { color: colors.inkMuted, fontFamily: fonts.ui },
              ]}>
              {message}
            </Text>
          ) : null}

          <ScrollView
            bounces={false}
            style={styles.list}
            contentContainerStyle={styles.listContent}>
            {actions.map((action, index) => (
              <Pressable
                key={`${action.label}-${index}`}
                onPress={() => {
                  onClose();
                  // Defer so the sheet closes before the next action/sheet opens.
                  requestAnimationFrame(() => action.onPress());
                }}
                style={({ pressed }) => [
                  styles.row,
                  {
                    borderTopColor: colors.line,
                    borderTopWidth: index === 0 && !title && !message ? 0 : StyleSheet.hairlineWidth,
                    backgroundColor: pressed ? colors.surfaceSunken : 'transparent',
                  },
                ]}>
                <Text
                  style={{
                    color: action.destructive
                      ? colors.accent
                      : action.muted
                        ? colors.inkMuted
                        : colors.ink,
                    fontFamily: fonts.uiMedium,
                    fontSize: 16,
                  }}>
                  {action.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>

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
    maxHeight: '72%',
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
    paddingHorizontal: space[2],
    marginBottom: 4,
  },
  message: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    paddingHorizontal: space[4],
    marginBottom: space[3],
  },
  list: {
    flexGrow: 0,
  },
  listContent: {
    paddingBottom: space[2],
  },
  row: {
    paddingVertical: 15,
    paddingHorizontal: space[2],
    alignItems: 'center',
  },
  cancel: {
    marginTop: space[2],
    marginBottom: space[1],
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
  },
});
