import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts } from '@/src/theme/tokens';

type Option<T extends string> = { id: T; label: string };

type Props<T extends string> = {
  options: readonly Option<T>[];
  value: T;
  onChange: (id: T) => void;
  style?: StyleProp<ViewStyle>;
};

/** Inset between the track and the thumb. */
const PAD = 3;

/**
 * One track, one raised thumb under the chosen segment.
 *
 * The thumb is placed by plain layout, not animated. An animated version
 * drifted out of step on the Search tab: a value set while the screen was
 * frozen in the background never reached the view, so the thumb sat under
 * Notes while Study was selected.
 */
export function SegmentedControl<T extends string>({ options, value, onChange, style }: Props<T>) {
  const { colors, isDark } = useTheme();
  const [width, setWidth] = useState(0);
  const index = Math.max(
    0,
    options.findIndex((o) => o.id === value)
  );
  const segment = width > 0 ? (width - PAD * 2) / options.length : 0;

  return (
    <View
      accessibilityRole="tablist"
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={[
        styles.track,
        { backgroundColor: isDark ? colors.surface : colors.surfaceSunken },
        style,
      ]}>
      {segment > 0 ? (
        <View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              width: segment,
              left: PAD + index * segment,
              backgroundColor: isDark ? colors.line : colors.surface,
              boxShadow: isDark ? undefined : '0 1px 3px rgba(26,22,19,0.14)',
            },
          ]}
        />
      ) : null}
      {options.map((option) => {
        const active = option.id === value;
        return (
          <Pressable
            key={option.id}
            onPress={() => onChange(option.id)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={styles.segment}>
            <Text
              numberOfLines={1}
              style={{
                color: active ? colors.ink : colors.inkMuted,
                fontFamily: active ? fonts.uiSemiBold : fonts.uiMedium,
                fontSize: 14,
              }}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    minHeight: 40,
    padding: PAD,
    borderRadius: 12,
  },
  thumb: {
    position: 'absolute',
    top: PAD,
    bottom: PAD,
    borderRadius: 9,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
  },
});
