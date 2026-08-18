import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { NoteHit } from '@/src/database/app/references';
import type { VerseRow, VerseWord } from '@/src/database/bible/queries';
import type { StoredSpans } from '@/src/features/bible/redLetter';
import { useVerseSelectionStore } from '@/src/features/bible/verseSelectionStore';
import { TaggedVerseText } from '@/src/features/lexicon/TaggedVerseText';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts } from '@/src/theme/tokens';

type Props = {
  row: VerseRow;
  words: VerseWord[] | undefined;
  notes: NoteHit[];
  compact: boolean;
  onToggleSelect: (verse: number) => void;
  onLongPress: (row: VerseRow) => void;
  onOpenNote: (noteId: string) => void;
  /** Transient wash after jumping here from the picker. */
  highlighted: boolean;
  /** Red-letter markup for this verse; undefined when it has none. */
  redSpans?: StoredSpans;
};

/** Also used by the interlinear rows, which don't go through VerseRowView. */
export function VerseNoteBacklinks({
  notes,
  compact,
  onOpenNote,
}: {
  notes: NoteHit[];
  compact: boolean;
  onOpenNote: (noteId: string) => void;
}) {
  const { colors } = useTheme();
  if (!notes.length) return null;

  if (compact) {
    const label =
      notes.length === 1
        ? `Your note · ${notes[0].title}`
        : `${notes.length} notes on this verse`;
    return (
      <Pressable
        onPress={() => onOpenNote(notes[0].noteId)}
        hitSlop={6}
        style={{ marginTop: 4, marginLeft: 22 }}>
        <Text
          style={{ color: colors.accent, fontFamily: fonts.ui, fontSize: 12 }}
          numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
    );
  }

  return (
    <View style={{ marginTop: 6, marginLeft: 22, gap: 4 }}>
      {notes.slice(0, 4).map((n) => (
        <Pressable key={n.noteId} onPress={() => onOpenNote(n.noteId)} hitSlop={4}>
          <Text
            style={{ color: colors.accent, fontFamily: fonts.uiMedium, fontSize: 12 }}
            numberOfLines={1}>
            Your notes · {n.title}
          </Text>
        </Pressable>
      ))}
      {notes.length > 4 ? (
        <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 11 }}>
          +{notes.length - 4} more
        </Text>
      ) : null}
    </View>
  );
}

/**
 * One verse.
 *
 * Memoized, and it reads its own selected flag straight from the store rather
 * than taking it as a prop. That combination is what keeps tapping a verse
 * from re-rendering the whole chapter: the parent doesn't re-render at all,
 * and every other row's selector returns the same boolean it returned before.
 *
 * Selection shows as an accent underline across every wrapped line of the
 * verse — never a filled background, which would put a tinted block behind
 * body text and break the reading-first typography.
 */
function VerseRowViewInner({
  row,
  words,
  notes,
  compact,
  onToggleSelect,
  onLongPress,
  onOpenNote,
  highlighted,
  redSpans,
}: Props) {
  const { colors } = useTheme();
  const selected = useVerseSelectionStore((s) => s.verses.has(row.verse));

  // Selection and the post-jump marker are both underlines. No fill, no box,
  // no border — structure in this app comes from whitespace and hairlines, and
  // a tinted block behind body text fights the reading.
  const underlined = selected || highlighted;

  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={() => onToggleSelect(row.verse)}
        onLongPress={() => onLongPress(row)}
        delayLongPress={280}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: selected }}
        accessibilityLabel={`Verse ${row.verse}`}
        accessibilityHint="Tap to select, long press for more actions">
        <TaggedVerseText
          verseNumber={row.verse}
          text={row.text}
          words={words}
          fontSize={compact ? 15 : 17}
          lineHeight={compact ? 24 : 28}
          redSpans={redSpans}
          underlined={underlined}
        />
      </Pressable>
      <VerseNoteBacklinks notes={notes} compact={compact} onOpenNote={onOpenNote} />
    </View>
  );
}

export const VerseRowView = memo(VerseRowViewInner);

const styles = StyleSheet.create({
  // Space between verses, nothing else. No surface, no rule, no radius.
  wrap: { paddingVertical: 7 },
});
