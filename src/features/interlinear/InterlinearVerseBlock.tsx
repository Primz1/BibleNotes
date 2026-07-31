import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { InterlinearToken } from '@/src/database/interlinear/queries';
import { openWordStudy } from '@/src/features/lexicon/openWordStudy';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space } from '@/src/theme/tokens';

type Props = {
  verseNumber: number;
  english: string;
  tokens: InterlinearToken[];
};

/**
 * Self-hosted interlinear row: original surface + gloss, tap → Strong's lexeme (offline).
 */
export function InterlinearVerseBlock({ verseNumber, english, tokens }: Props) {
  const { colors } = useTheme();

  return (
    <View style={styles.wrap}>
      <Text style={{ color: colors.ink, fontFamily: fonts.reading, fontSize: 16, lineHeight: 26 }}>
        <Text style={{ fontFamily: fonts.mono, color: colors.accent, fontSize: 11 }}>
          {verseNumber}{' '}
        </Text>
        {english}
      </Text>

      <View style={styles.grid}>
        {tokens.map((t) => {
          const tagged = !!t.strongs;
          return (
            <Pressable
              key={t.id}
              onPress={() => {
                if (t.strongs) void openWordStudy(t.gloss || t.surface, t.strongs);
              }}
              disabled={!tagged}
              style={[
                styles.cell,
                {
                  backgroundColor: tagged ? colors.accentTint : colors.surfaceSunken,
                  borderColor: colors.line,
                  opacity: tagged ? 1 : 0.7,
                },
              ]}>
              <Text
                style={{
                  color: colors.ink,
                  fontFamily: fonts.reading,
                  fontSize: 15,
                  lineHeight: 20,
                  textAlign: 'center',
                }}>
                {t.surface}
              </Text>
              {t.translit ? (
                <Text
                  style={{
                    color: colors.inkFaint,
                    fontFamily: fonts.ui,
                    fontSize: 10,
                    textAlign: 'center',
                    marginTop: 2,
                  }}>
                  {t.translit}
                </Text>
              ) : null}
              <Text
                style={{
                  color: tagged ? colors.accent : colors.inkMuted,
                  fontFamily: fonts.uiMedium,
                  fontSize: 11,
                  textAlign: 'center',
                  marginTop: 3,
                }}>
                {t.gloss && t.gloss !== '-' ? t.gloss : '·'}
              </Text>
              {t.strongs ? (
                <Text
                  style={{
                    color: colors.inkFaint,
                    fontFamily: fonts.mono,
                    fontSize: 9,
                    textAlign: 'center',
                    marginTop: 2,
                  }}>
                  {t.strongs}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingVertical: space[2],
    gap: 8,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  cell: {
    minWidth: 64,
    maxWidth: 120,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: radius.chip,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
