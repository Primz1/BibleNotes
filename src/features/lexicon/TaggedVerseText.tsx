import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { VerseWord } from '@/src/database/bible/queries';
import { openWordStudy } from '@/src/features/lexicon/openWordStudy';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts } from '@/src/theme/tokens';

type Props = {
  verseNumber: number;
  text: string;
  words?: VerseWord[];
  fontSize?: number;
  lineHeight?: number;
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
}: Props) {
  const { colors } = useTheme();

  if (words && words.length > 0) {
    return (
      <View style={styles.row}>
        <Text style={{ fontFamily: fonts.mono, color: colors.accent, fontSize: 11, lineHeight }}>
          {verseNumber}{' '}
        </Text>
        <Text style={{ flex: 1, flexWrap: 'wrap' }}>
          {words.map((w, i) => {
            const tagged = !!w.strongs_number;
            return (
              <Text key={`${w.position}-${i}`}>
                <Text
                  onPress={() => void openWordStudy(w.word, w.strongs_number)}
                  style={{
                    color: tagged ? colors.ink : colors.ink,
                    fontFamily: fonts.reading,
                    fontSize,
                    lineHeight,
                    textDecorationLine: tagged ? 'underline' : 'none',
                    textDecorationColor: tagged ? colors.accentTint : 'transparent',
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

  return (
    <Text style={{ color: colors.ink, fontFamily: fonts.reading, fontSize, lineHeight }}>
      <Text style={{ fontFamily: fonts.mono, color: colors.accent, fontSize: 11 }}>
        {verseNumber}{' '}
      </Text>
      {text}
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
