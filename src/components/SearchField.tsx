import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Search, X } from 'lucide-react-native';

import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts } from '@/src/theme/tokens';
import { scaled } from '@/src/utils/scale';

type Props = {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  autoFocus?: boolean;
  /** Shorter field for the note's split pane. */
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** Filled search input: no resting border, a quiet ring while focused. */
export function SearchField({
  value,
  onChangeText,
  placeholder,
  autoFocus,
  compact = false,
  style,
}: Props) {
  const { colors, isDark } = useTheme();
  const [focused, setFocused] = useState(false);

  return (
    <View
      style={[
        styles.field,
        {
          minHeight: compact ? 40 : 46,
          backgroundColor: isDark ? colors.surface : colors.surfaceSunken,
          // The border is always drawn so focusing never shifts the layout.
          // Neutral, not accent: the accent colour is reserved for Scripture.
          borderColor: focused ? colors.inkFaint : 'transparent',
        },
        style,
      ]}>
      <Search
        size={scaled(compact ? 16 : 18)}
        color={focused ? colors.ink : colors.inkFaint}
        strokeWidth={2}
      />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.inkFaint}
        selectionColor={colors.accent}
        autoFocus={autoFocus}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[
          styles.input,
          { color: colors.ink, fontFamily: fonts.ui, fontSize: compact ? 15 : 16 },
        ]}
      />
      {value ? (
        <Pressable
          onPress={() => onChangeText('')}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          style={({ pressed }) => [
            styles.clear,
            { backgroundColor: colors.inkFaint, opacity: pressed ? 0.6 : 1 },
          ]}>
          <X size={12} color={isDark ? colors.bg : colors.surface} strokeWidth={3} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  input: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 0,
  },
  clear: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
