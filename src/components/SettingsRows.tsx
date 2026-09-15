import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';

import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space } from '@/src/theme/tokens';

/**
 * Building blocks for settings-style screens. Ink & Ribbon throughout: a small
 * caps label over rows divided by hairlines — no cards, no fills — and ink,
 * not accent, for anything that is merely a control.
 */

/** Hairline under a row unless it is the last in its section. */
export function divider(color: string, last: boolean) {
  return { borderBottomColor: color, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth };
}

export function Section({
  label,
  first = false,
  children,
}: {
  label: string;
  /** The first section sits closer to the header. */
  first?: boolean;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={[rowStyles.section, first && rowStyles.sectionFirst]}>
      <Text style={[rowStyles.sectionLabel, { color: colors.inkMuted, fontFamily: fonts.uiSemiBold }]}>
        {label}
      </Text>
      {children}
    </View>
  );
}

/** Title with an optional second line. */
export function RowText({
  title,
  detail,
  titleColor,
}: {
  title: string;
  detail?: string;
  titleColor?: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={rowStyles.body}>
      <Text style={[rowStyles.title, { color: titleColor ?? colors.ink, fontFamily: fonts.uiMedium }]}>
        {title}
      </Text>
      {detail ? (
        <Text style={[rowStyles.detail, { color: colors.inkFaint, fontFamily: fonts.ui }]}>
          {detail}
        </Text>
      ) : null}
    </View>
  );
}

/** Opens another screen. */
export function NavRow({
  title,
  detail,
  value,
  onPress,
  last = false,
}: {
  title: string;
  detail?: string;
  value?: string;
  onPress: () => void;
  last?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        rowStyles.row,
        divider(colors.line, last),
        { opacity: pressed ? 0.55 : 1 },
      ]}>
      <RowText title={title} detail={detail} />
      {value ? (
        <Text style={[rowStyles.value, { color: colors.inkMuted, fontFamily: fonts.ui }]}>{value}</Text>
      ) : null}
      <ChevronRight size={18} color={colors.inkFaint} strokeWidth={2} />
    </Pressable>
  );
}

/** An on/off preference. The whole row toggles, not just the switch. */
export function ToggleRow({
  title,
  detail,
  value,
  disabled = false,
  onValueChange,
  last = false,
}: {
  title: string;
  detail?: string;
  value: boolean;
  disabled?: boolean;
  onValueChange: (next: boolean) => void;
  last?: boolean;
}) {
  const { colors, isDark } = useTheme();
  return (
    <Pressable
      onPress={disabled ? undefined : () => onValueChange(!value)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      style={({ pressed }) => [
        rowStyles.row,
        divider(colors.line, last),
        { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 },
      ]}>
      <RowText title={title} detail={detail} />
      <Switch
        value={value}
        disabled={disabled}
        onValueChange={onValueChange}
        // The thumb must always be the brightest part of the switch. A dark
        // thumb on a cream track (dark theme, on) read as "off" at a glance.
        trackColor={{
          false: isDark ? colors.line : colors.inkFaint,
          true: isDark ? colors.inkMuted : colors.ink,
        }}
        thumbColor={isDark ? (value ? colors.ink : colors.inkFaint) : colors.surface}
        ios_backgroundColor={isDark ? colors.line : colors.inkFaint}
      />
    </Pressable>
  );
}

/** A label and a figure, read-only. */
export function ValueRow({
  title,
  value,
  emphasis = false,
  last = false,
}: {
  title: string;
  value: string;
  emphasis?: boolean;
  last?: boolean;
}) {
  const { colors } = useTheme();
  const face = emphasis ? fonts.uiSemiBold : fonts.uiMedium;
  return (
    <View style={[rowStyles.row, divider(colors.line, last)]}>
      <Text style={[rowStyles.title, rowStyles.flex, { color: colors.ink, fontFamily: face }]}>
        {title}
      </Text>
      <Text
        style={[
          rowStyles.value,
          { color: emphasis ? colors.ink : colors.inkMuted, fontFamily: emphasis ? face : fonts.ui },
        ]}>
        {value}
      </Text>
    </View>
  );
}

export const rowStyles = StyleSheet.create({
  flex: { flex: 1 },
  section: {
    paddingHorizontal: space[5],
    marginTop: space[6],
  },
  sectionFirst: {
    marginTop: space[2],
  },
  sectionLabel: {
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: space[1],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 52,
    paddingVertical: 12,
  },
  body: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 15,
    lineHeight: 21,
  },
  detail: {
    fontSize: 13,
    lineHeight: 18,
  },
  value: {
    fontSize: 15,
    lineHeight: 21,
    fontVariant: ['tabular-nums'],
  },
});
