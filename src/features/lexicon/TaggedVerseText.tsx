import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { VerseWord } from '@/src/database/bible/queries';
import { segmentVerse, type StoredSpans } from '@/src/features/bible/redLetter';
import { openWordStudy } from '@/src/features/lexicon/openWordStudy';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts } from '@/src/theme/tokens';

type Props = {
  verseNumber: number;
  text: string;
  words?: VerseWord[];
  fontSize?: number;
  lineHeight?: number;
  /**
   * Red-letter markup for this verse, straight from the database:
   * `undefined` = none, `null` = whole verse, otherwise "start-end" pairs.
   */
  redSpans?: StoredSpans;
  /** Selected or just-jumped-to: underline every wrapped line. */
  underlined?: boolean;
};

/**
 * Renders a verse. When Strong's-tagged `words` exist (BSB), each token is tappable.
 * Untagged translations fall back to plain text (long-press still available on the row).
 */
export function TaggedVerseText({
  verseNumber,
  text,
  words,
  fontSize = 17,
  lineHeight = 28,
  redSpans,
  underlined = false,
}: Props) {
  const { colors } = useTheme();
  // Applied on the outer Text so it runs under every wrapped line, including
  // the red segments, rather than only the first.
  const underline = underlined
    ? {
        textDecorationLine: 'underline' as const,
        textDecorationColor: colors.accent,
      }
    : null;

  if (words && words.length > 0) {
    return (
      <View style={styles.row}>
        <Text style={{ fontFamily: fonts.mono, color: colors.accent, fontSize: 11, lineHeight }}>
          {verseNumber}{' '}
        </Text>
        {/* `underline` must sit on this outer node, not the word nodes. It is
            the selection indicator, and it was missing here entirely: tapping a
            verse in a tagged translation set the selection state but drew
            nothing, because this branch returns before the untagged renderer
            that applies it. */}
        <Text style={[{ flex: 1, flexWrap: 'wrap' }, underline]}>
          {words.map((w, i) => {
            const tagged = !!w.strongs_number;
            return (
              <Text key={`${w.position}-${i}`}>
                <Text
                  onPress={tagged ? () => void openWordStudy(w.word, w.strongs_number) : undefined}
                  style={{
                    color: colors.ink,
                    fontFamily: fonts.reading,
                    fontSize,
                    lineHeight,
                    // Suppressed while selected: the per-word tint and the
                    // selection rule are both accent underlines, and drawing
                    // both turns the line into a smear.
                    textDecorationLine: tagged && !underlined ? 'underline' : 'none',
                    textDecorationColor: tagged && !underlined ? colors.accentTint : 'transparent',
                  }}>
                  {w.word}
                </Text>
                {i < words.length - 1 ? (
                  <Text style={{ fontFamily: fonts.reading, fontSize, lineHeight, color: colors.ink }}>
                    {' '}
                  </Text>
                ) : null}
              </Text>
            );
          })}
        </Text>
      </View>
    );
  }

  // Untagged translations: one text node, plus at most a few more when the
  // verse actually contains words of Christ.
  const segments = segmentVerse(text, redSpans);

  return (
    <Text
      style={[
        { color: colors.ink, fontFamily: fonts.reading, fontSize, lineHeight },
        underline,
      ]}>
      <Text style={{ fontFamily: fonts.mono, color: colors.accent, fontSize: 11 }}>
        {verseNumber}{' '}
      </Text>
      {segments.length === 1 ? (
        // Fast path — no red at all, or the whole verse is red. No splitting,
        // no extra nodes; only the colour differs.
        segments[0].red ? (
          <Text style={{ color: colors.redletter }}>{segments[0].text}</Text>
        ) : (
          text
        )
      ) : (
        segments.map((segment, i) =>
          segment.red ? (
            <Text key={i} style={{ color: colors.redletter }}>
              {segment.text}
            </Text>
          ) : (
            <Text key={i}>{segment.text}</Text>
          )
        )
      )}
    </Text>
  );
}

/** Compact chip row used in ribbon lexicon tab. */
export function LexiconWordChips({ words }: { words: VerseWord[] }) {
  const { colors } = useTheme();
  return (
    <View style={styles.chips}>
      {words.map((w) => (
        <Pressable
          key={`${w.position}-${w.word}`}
          onPress={() => void openWordStudy(w.word, w.strongs_number)}
          style={[
            styles.chip,
            {
              backgroundColor: w.strongs_number ? colors.accentTint : colors.surfaceSunken,
            },
          ]}>
          <Text
            style={{
              color: w.strongs_number ? colors.accent : colors.ink,
              fontFamily: fonts.reading,
              fontSize: 15,
            }}>
            {w.word}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
});
