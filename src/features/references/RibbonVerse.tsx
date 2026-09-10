import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { ChevronDown } from 'lucide-react-native';

import { getBibleDb } from '@/src/database/bible';
import {
  getCrossReferences,
  getVerseWords,
  getVerses,
  type CrossRefRow,
  type VerseRow,
  type VerseWord,
} from '@/src/database/bible/queries';
import { useBibleStore } from '@/src/features/bible/store';
import { getChapterContext } from '@/src/features/references/verseContextCache';
import { LexiconWordChips } from '@/src/features/lexicon/TaggedVerseText';
import { openWordStudy } from '@/src/features/lexicon/openWordStudy';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, motion, radius, space, type } from '@/src/theme/tokens';
import { formatReference } from '@/src/utils/bookNames';
import { parseReference } from '@/src/utils/parseReference';

type Tab = 'verse' | 'context' | 'cross-refs' | 'lexicon';

type Props = {
  label: string;
  bookId?: number;
  chapter?: number;
  verseStart?: number;
  verseEnd?: number | null;
  initiallyOpen?: boolean;
  /**
   * Second tap within {@link DOUBLE_TAP_MS}, when supplied.
   *
   * Both gestures have to live on this one Pressable. Wrapping the ribbon in an
   * outer Pressable — which is what the note editor did — meant the wrapper
   * swallowed every tap and the ribbon could never open at all.
   */
  onDoubleTap?: () => void;
  /** Long-press, for a host that wants an edit affordance on the ribbon. */
  onLongPress?: () => void;
  /**
   * Reported to assistive tech only. The visual belongs to the host: in a note
   * the whole card is washed, because Backspace removes the card rather than
   * just the ribbon, and painting both would double the tint.
   */
  selected?: boolean;
};

/** Generous: these ribbons sit inside a text editor, not a button bar. */
const DOUBLE_TAP_MS = 320;

export function RibbonVerse({
  label,
  bookId: bookIdProp,
  chapter: chapterProp,
  verseStart: verseStartProp,
  verseEnd: verseEndProp,
  initiallyOpen = false,
  onDoubleTap,
  onLongPress,
  selected = false,
}: Props) {
  const { colors } = useTheme();
  const translation = useBibleStore((s) => s.translation);
  const [open, setOpen] = useState(initiallyOpen);
  const [tab, setTab] = useState<Tab>('verse');
  const [verses, setVerses] = useState<VerseRow[]>([]);
  const [context, setContext] = useState<VerseRow[]>([]);
  const [xrefs, setXrefs] = useState<(CrossRefRow & { preview?: string; label: string })[]>([]);
  const [words, setWords] = useState<VerseWord[]>([]);
  const [loading, setLoading] = useState(false);

  const parsed = parseReference(label);
  const bookId = bookIdProp ?? parsed?.bookId;
  const chapter = chapterProp ?? parsed?.chapter;
  const verseStart = verseStartProp ?? parsed?.verseStart ?? 1;
  const verseEnd = verseEndProp ?? parsed?.verseEnd ?? verseStart;
  const displayLabel =
    bookId && chapter
      ? formatReference(bookId, chapter, verseStart, verseEnd)
      : label;

  useEffect(() => {
    if (!open || !bookId || !chapter) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const db = await getBibleDb();
        const vs = await getVerses(db, {
          translation,
          bookId,
          chapter,
          verseStart,
          verseEnd: verseEnd ?? verseStart,
        });
        if (cancelled) return;
        setVerses(vs);

        const ctx = await getChapterContext(db, translation, bookId, chapter);
        if (!cancelled) setContext(ctx);

        if (vs[0]) {
          let tagged = await getVerseWords(db, vs[0].id);
          // Word-level Strong's maps ship with BSB — fall back so notes still study well.
          if (!tagged.length && translation !== 'BSB') {
            const bsbRows = await getVerses(db, {
              translation: 'BSB',
              bookId,
              chapter,
              verseStart,
              verseEnd: verseEnd ?? verseStart,
            });
            if (bsbRows[0]) tagged = await getVerseWords(db, bsbRows[0].id);
          }
          if (!cancelled) setWords(tagged);
        }

        const refs = await getCrossReferences(db, bookId, chapter, verseStart);
        const enriched = await Promise.all(
          refs.map(async (r) => {
            const previewRows = await getVerses(db, {
              translation,
              bookId: r.to_book,
              chapter: r.to_chapter,
              verseStart: r.to_verse_start,
              verseEnd: r.to_verse_end ?? r.to_verse_start,
            });
            return {
              ...r,
              label: formatReference(
                r.to_book,
                r.to_chapter,
                r.to_verse_start,
                r.to_verse_end
              ),
              preview: previewRows.map((v) => v.text).join(' '),
            };
          })
        );
        if (!cancelled) setXrefs(enriched);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, bookId, chapter, verseStart, verseEnd, translation]);

  const lastTapAt = useRef(0);
  const pendingTap = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (pendingTap.current) clearTimeout(pendingTap.current);
    };
  }, []);

  /**
   * Single tap opens or closes; a quick second tap arms for Backspace.
   *
   * The open/close is delayed until the double-tap window expires so a
   * double-tap never flickers the panel open then shut. Both gestures live on
   * this one Pressable — nesting a wrapper used to swallow every tap.
   */
  const onPress = () => {
    const now = Date.now();
    if (onDoubleTap && now - lastTapAt.current < DOUBLE_TAP_MS) {
      lastTapAt.current = 0;
      if (pendingTap.current) {
        clearTimeout(pendingTap.current);
        pendingTap.current = null;
      }
      onDoubleTap();
      return;
    }

    lastTapAt.current = now;
    if (!onDoubleTap) {
      setOpen((v) => !v);
      return;
    }

    if (pendingTap.current) clearTimeout(pendingTap.current);
    pendingTap.current = setTimeout(() => {
      pendingTap.current = null;
      setOpen((v) => !v);
    }, DOUBLE_TAP_MS);
  };

  const onWordPress = (word: string, strongs?: string | null) => {
    void openWordStudy(word, strongs);
  };

  return (
    <Animated.View
      layout={LinearTransition.duration(motion.verse)}
      style={[
        styles.wrap,
        open && { borderLeftColor: colors.accent, borderLeftWidth: 2, paddingLeft: 12 },
      ]}>
      <Pressable
        onPress={onPress}
        onLongPress={onLongPress}
        delayLongPress={350}
        style={styles.header}
        accessibilityRole="button"
        accessibilityState={{ expanded: open, selected }}
        accessibilityHint={
          onDoubleTap
            ? 'Tap to open the verse. Double-tap to select it, then Backspace to remove.'
            : undefined
        }>
        <Text
          style={[
            styles.ref,
            {
              color: colors.accent,
              fontFamily: fonts.uiMedium,
              textDecorationLine: open ? 'none' : 'underline',
              textDecorationColor: colors.accent,
            },
          ]}>
          {displayLabel}
        </Text>
        <ChevronDown
          size={12}
          color={colors.accent}
          style={{ transform: [{ rotate: open ? '0deg' : '-90deg' }] }}
        />
      </Pressable>

      {open ? (
        <Animated.View
          entering={FadeIn.duration(motion.verse)}
          exiting={FadeOut.duration(motion.fast)}
          style={styles.body}>
          <Text style={[styles.meta, { color: colors.inkMuted, fontFamily: fonts.uiMedium }]}>
            {displayLabel} · {translation}
          </Text>

          <View style={[styles.tabs, { borderBottomColor: colors.line }]}>
            {(
              [
                ['verse', 'Verse'],
                ['context', 'Context'],
                ['cross-refs', 'Cross-refs'],
                ['lexicon', 'Lexicon'],
              ] as const
            ).map(([id, name]) => (
              <Pressable key={id} onPress={() => setTab(id)}>
                <Text
                  style={{
                    fontFamily: fonts.uiMedium,
                    fontSize: 13,
                    color: tab === id ? colors.accent : colors.inkMuted,
                    borderBottomWidth: tab === id ? 1.5 : 0,
                    borderBottomColor: colors.accent,
                    paddingBottom: 8,
                  }}>
                  {name}
                </Text>
              </Pressable>
            ))}
          </View>

          {loading ? (
            <ActivityIndicator color={colors.inkMuted} style={{ marginTop: 12 }} />
          ) : null}

          {!loading && tab === 'verse' ? (
            <View style={{ marginTop: 10 }}>
              {verses.map((v) => (
                <Text
                  key={v.id}
                  style={[styles.verseText, { color: colors.ink, fontFamily: fonts.readingItalic }]}>
                  <Text style={{ fontFamily: fonts.mono, color: colors.accent, fontSize: 11 }}>
                    {v.verse}{' '}
                  </Text>
                  {v.text}
                </Text>
              ))}
            </View>
          ) : null}

          {!loading && tab === 'context' ? (
            <View style={{ marginTop: 10 }}>
              {context.map((v) => {
                const active = v.verse >= verseStart && v.verse <= (verseEnd ?? verseStart);
                return (
                  <Text
                    key={v.id}
                    style={[
                      styles.verseText,
                      {
                        // Active state is carried by ink vs ink-muted alone; a
                        // fill behind reading text is what this pass removes.
                        color: active ? colors.ink : colors.inkMuted,
                        fontFamily: fonts.readingItalic,
                      },
                    ]}>
                    <Text style={{ fontFamily: fonts.mono, color: colors.accent, fontSize: 11 }}>
                      {v.verse}{' '}
                    </Text>
                    {v.text}
                  </Text>
                );
              })}
            </View>
          ) : null}

          {!loading && tab === 'cross-refs' ? (
            <View style={{ marginTop: 10, gap: 12 }}>
              {xrefs.length === 0 ? (
                <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui }}>
                  No cross-references for this verse yet.
                </Text>
              ) : (
                xrefs.map((r) => (
                  <View key={`${r.to_book}-${r.to_chapter}-${r.to_verse_start}`}>
                    <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium, fontSize: 15 }}>
                      {r.label}
                    </Text>
                    {r.preview ? (
                      <Text
                        numberOfLines={3}
                        style={{
                          marginTop: 2,
                          color: colors.inkMuted,
                          fontFamily: fonts.reading,
                          fontSize: 15,
                          lineHeight: 22,
                        }}>
                        {r.preview}
                      </Text>
                    ) : null}
                  </View>
                ))
              )}
            </View>
          ) : null}

          {!loading && tab === 'lexicon' ? (
            <View style={{ marginTop: 10 }}>
              {words.length > 0 ? (
                <LexiconWordChips words={words} />
              ) : (
                <>
                  <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, marginBottom: 8 }}>
                    {translation === 'BSB'
                      ? 'No word map for this verse.'
                      : 'Switch to BSB for full Strong\'s word maps, or tap a word to search.'}
                  </Text>
                  {verses[0] ? (
                    <View style={styles.wordRow}>
                      {verses[0].text.split(/\s+/).map((w, i) => (
                        <Pressable key={`${i}-${w}`} onPress={() => onWordPress(w)}>
                          <Text
                            style={{
                              color: colors.ink,
                              fontFamily: fonts.readingItalic,
                              fontSize: 17,
                              lineHeight: 28,
                              marginRight: 6,
                            }}>
                            {w}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
                </>
              )}
            </View>
          ) : null}
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginVertical: space[3],
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ref: {
    fontSize: 15,
    lineHeight: 22,
  },
  body: {
    paddingTop: 8,
    paddingBottom: 4,
  },
  meta: {
    ...type.label,
  },
  tabs: {
    flexDirection: 'row',
    gap: 14,
    marginTop: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  verseText: {
    ...type.reading,
    marginBottom: 6,
  },
  wordRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  wordChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.chip,
  },
});
