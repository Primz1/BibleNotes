import { memo } from 'react';
import { StyleSheet, Text, type StyleProp, type TextStyle } from 'react-native';

import type { Mark } from '@/src/types/blocks';
import { toSegments } from '@/src/utils/marks';
import { useTheme } from '@/src/theme/ThemeProvider';

type Props = {
  text: string;
  marks?: Mark[];
  /** Must match the TextInput this stands in for, or the line shifts on focus. */
  style: StyleProp<TextStyle>;
  /** Tap on ordinary text — hands back the offset to put the caret at. */
  onEditAt: (caret: number) => void;
  /** Tap on a marked reference. */
  onOpenRef: (mark: Extract<Mark, { type: 'ref' }>) => void;
};

/**
 * The read-only face of a line that carries marks.
 *
 * React Native has no rich editable input: a `TextInput` holds one flat string,
 * so a reference can't be tinted and tapped *while* the line is being edited.
 * Rather than reach for a native rich-text module, a marked line renders as
 * `Text` when it isn't focused and swaps to the ordinary `TextInput` when it
 * is. Editing, caret behaviour and Backspace are therefore completely
 * unchanged — the reference is still just characters in the string.
 *
 * Only lines that actually carry marks take this path; everything else stays a
 * plain `TextInput` and keeps exact tap-to-caret placement.
 */
export const MarkedText = memo(function MarkedText({
  text,
  marks,
  style,
  onEditAt,
  onOpenRef,
}: Props) {
  const { colors } = useTheme();
  const segments = toSegments(text, marks);
  let offset = 0;

  return (
    // The parent owns every point that isn't a glyph of a marked run — the
    // trailing area past the end of the line above all. Without this a
    // reference sitting at the end of a line swallowed taps aimed just after
    // it, so trying to put the cursor there navigated instead.
    <Text
      style={[styles.line, style]}
      onPress={() => onEditAt(text.length)}
      suppressHighlighting>
      {segments.map((segment, i) => {
        const start = offset;
        offset += segment.text.length;

        if (segment.mark?.type === 'ref') {
          const mark = segment.mark;
          return (
            <Text
              key={`${start}-${i}`}
              onPress={() => onOpenRef(mark)}
              suppressHighlighting
              accessibilityRole="link"
              accessibilityLabel={`${mark.label}. Open this verse.`}
              style={{
                color: colors.accent,
                textDecorationLine: 'underline',
                textDecorationColor: colors.accent,
              }}>
              {segment.text}
            </Text>
          );
        }

        // Tapping plain text puts the caret at the end of the run that was
        // touched — not the exact character, but close enough to carry on
        // typing, and the line becomes a real input the moment it focuses.
        const caret = start + segment.text.length;
        return (
          <Text key={`${start}-${i}`} onPress={() => onEditAt(caret)} suppressHighlighting>
            {segment.text}
          </Text>
        );
      })}
    </Text>
  );
});

const styles = StyleSheet.create({
  /**
   * Neutralise the metric differences between `Text` and `TextInput` so the
   * swap on focus doesn't move the line. Android's `TextInput` carries its own
   * padding and `includeFontPadding` behaviour; matching them here is what
   * stops the jump — no fixed height involved.
   */
  line: {
    padding: 0,
    margin: 0,
    includeFontPadding: false,
    textAlignVertical: 'top',
  },
});
