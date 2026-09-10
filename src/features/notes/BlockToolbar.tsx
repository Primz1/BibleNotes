import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Bookmark, CheckSquare, Redo2, Underline, Undo2 } from 'lucide-react-native';

import type { Block, BulletListStyle, HeadingLevel } from '@/src/types/blocks';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space } from '@/src/theme/tokens';
import { BULLET_LIST_STYLES } from './bulletListStyle';
import { HEADING_LEVELS } from './headingStyle';

export type BlockInsertType =
  | 'heading'
  | 'bullet'
  | 'checklist'
  | 'quote'
  | 'scripture'
  /**
   * Mark the reference already typed on this line as a verse, in place.
   * Unlike `scripture`, it inserts nothing — the words stay editable text.
   */
  | 'verseMark';

export type FormatOptions = {
  listStyle?: BulletListStyle;
  headingLevel?: HeadingLevel;
  /** Present = set explicitly; absent = leave the block's current value. */
  underline?: boolean;
};

type Props = {
  onInsert: (type: BlockInsertType, opts?: FormatOptions) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  /** Kept for callers; formatting no longer dims buttons. */
  blocks?: Block[];
};

/** Comfortably past the 48dp Android minimum, since these sit under the thumb. */
const HIT = 48;

/**
 * Formatting rail.
 *
 * Everything is on one horizontally scrollable row, and everything is
 * *visible*. The previous version fitted seven buttons on screen by hiding
 * heading sizes and list styles behind a long-press on H and on the bullet
 * icon — eight options with no affordance whatsoever pointing at them. Nobody
 * finds those. A rail that scrolls is the ordinary phone-keyboard-toolbar
 * pattern and costs a swipe instead of a secret.
 *
 * Groups are separated by hairlines rather than boxes or fills, so the row
 * still reads as one continuous strip of ink.
 */
export function BlockToolbar({
  onInsert,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
}: Props) {
  const { colors } = useTheme();
  const iconColor = colors.inkMuted;

  /**
   * Sticky across heading picks: choose the rule, then tap a size. Kept local
   * because it's a toolbar preference, not document state — the underline
   * itself lands on the block through `onInsert`.
   */
  const [headingUnderline, setHeadingUnderline] = useState(false);

  return (
    <View style={[styles.bar, { borderTopColor: colors.line, backgroundColor: colors.surface }]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
        contentContainerStyle={styles.rail}>
        {HEADING_LEVELS.map((h) => (
          <Btn
            key={h.level}
            label={`${h.label}${headingUnderline ? ', underlined' : ''}`}
            onPress={() => onInsert('heading', { headingLevel: h.level, underline: headingUnderline })}>
            <Text
              style={{
                color: iconColor,
                fontFamily: fonts.uiSemiBold,
                // Sizes hint at the result without changing the row height.
                fontSize: h.level === 1 ? 17 : h.level === 2 ? 15 : 13,
                textDecorationLine: headingUnderline ? 'underline' : 'none',
              }}>
              {h.preview}
            </Text>
          </Btn>
        ))}

        <Btn
          label="Underline headings"
          role="switch"
          checked={headingUnderline}
          onPress={() => setHeadingUnderline((u) => !u)}>
          <Underline
            size={18}
            color={headingUnderline ? colors.ink : iconColor}
            strokeWidth={headingUnderline ? 2.2 : 1.75}
          />
        </Btn>

        <Rule />

        {BULLET_LIST_STYLES.map((style) => (
          <Btn
            key={style.id}
            label={style.label}
            onPress={() => onInsert('bullet', { listStyle: style.id })}>
            <Text
              style={{
                color: iconColor,
                fontFamily: fonts.uiSemiBold,
                fontSize: style.id === 'disc' ? 18 : 15,
              }}>
              {style.preview}
            </Text>
          </Btn>
        ))}

        <Rule />

        <Btn label="Checklist" onPress={() => onInsert('checklist')}>
          <CheckSquare size={18} color={iconColor} strokeWidth={1.75} />
        </Btn>
        <Btn label="Quote" onPress={() => onInsert('quote')}>
          <Text style={{ color: iconColor, fontFamily: fonts.reading, fontSize: 20 }}>
            &ldquo;
          </Text>
        </Btn>
        <Btn label="Make verse" onPress={() => onInsert('verseMark')}>
          <Bookmark size={18} color={iconColor} strokeWidth={1.75} />
        </Btn>
      </ScrollView>

      {/* Pinned outside the scroll. Undo is the one control you reach for
          *because* something went wrong, and having to find it first is the
          worst possible moment to make someone swipe. */}
      <View style={[styles.pinned, { borderLeftColor: colors.line }]}>
        <Btn label="Undo" disabled={!canUndo || !onUndo} onPress={() => onUndo?.()}>
          <Undo2
            size={18}
            color={canUndo && onUndo ? iconColor : colors.inkFaint}
            strokeWidth={1.75}
          />
        </Btn>
        <Btn label="Redo" disabled={!canRedo || !onRedo} onPress={() => onRedo?.()}>
          <Redo2
            size={18}
            color={canRedo && onRedo ? iconColor : colors.inkFaint}
            strokeWidth={1.75}
          />
        </Btn>
      </View>
    </View>
  );
}

function Btn({
  children,
  label,
  onPress,
  disabled,
  role,
  checked,
}: {
  children: ReactNode;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  role?: 'switch';
  checked?: boolean;
}) {
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      accessibilityRole={role ?? 'button'}
      accessibilityLabel={label}
      accessibilityState={role === 'switch' ? { checked } : { disabled: !!disabled }}
      style={({ pressed }) => [styles.btn, { opacity: disabled ? 0.4 : pressed ? 0.5 : 1 }]}>
      {children}
    </Pressable>
  );
}

/** Group divider. A hairline, never a box. */
function Rule() {
  const { colors } = useTheme();
  return <View style={[styles.rule, { backgroundColor: colors.line }]} />;
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    /**
     * Deliberate inset, not decoration.
     *
     * The screen pads the toolbar up by `keyboardDidShow`'s reported height,
     * and on this Samsung that under-reports by about 12dp — its own key row
     * (clipboard, emoji, settings) appears after the event fires, so the keys
     * end up taller than the number the app was given. The row therefore sits
     * ~12dp lower than it should and the bottom of the controls goes under the
     * keyboard.
     *
     * The previous toolbar had `paddingVertical: 12` and never showed the
     * problem: its icons were inset far enough that the clipped strip was
     * empty. Measured on device at 48dp targets, the bottom 32px of every
     * button was behind the keys. Keeping an inset here absorbs the
     * discrepancy without trusting a number the platform gets wrong.
     */
    paddingBottom: space[3],
  },
  rail: {
    alignItems: 'center',
    paddingHorizontal: space[3],
  },
  btn: {
    minWidth: HIT,
    height: HIT,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  rule: {
    width: StyleSheet.hairlineWidth,
    height: 20,
    marginHorizontal: space[2],
  },
  pinned: {
    flexDirection: 'row',
    alignItems: 'center',
    borderLeftWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space[1],
  },
});
