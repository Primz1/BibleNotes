import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space } from '@/src/theme/tokens';

type Props = {
  visible: boolean;
  message: string;
  onUndo: () => void;
  onDismiss: () => void;
};

export function UndoToast({ visible, message, onUndo, onDismiss }: Props) {
  const { colors } = useTheme();
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) {
      Animated.timing(opacity, { toValue: 0, duration: 160, useNativeDriver: true }).start();
      return;
    }
    Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    const t = setTimeout(onDismiss, 5200);
    return () => clearTimeout(t);
  }, [visible, onDismiss, opacity]);

  if (!visible) return null;

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[styles.wrap, { opacity }]}>
      <View
        style={[
          styles.toast,
          { backgroundColor: colors.ink, borderColor: colors.line },
        ]}>
        <Text style={{ color: colors.bg, fontFamily: fonts.ui, flex: 1, fontSize: 14 }} numberOfLines={2}>
          {message}
        </Text>
        <Pressable onPress={onUndo} hitSlop={8}>
          <Text style={{ color: colors.highlight, fontFamily: fonts.uiSemiBold, fontSize: 14 }}>
            Undo
          </Text>
        </Pressable>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: space[4],
    right: space[4],
    bottom: space[6],
    zIndex: 40,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: radius.button,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
