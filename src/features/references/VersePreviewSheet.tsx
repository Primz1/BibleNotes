import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getBibleDb } from '@/src/database/bible';
import { getVerses, type VerseRow } from '@/src/database/bible/queries';
import { useBibleStore } from '@/src/features/bible/store';
import { useNoteUiStore } from '@/src/features/notes/noteUiStore';
import { useVersePreviewStore } from '@/src/features/references/versePreviewStore';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space, type } from '@/src/theme/tokens';

/**
 * The light passage view — what a tapped reference opens.
 *
 * One indexed read for the verses asked for and nothing else: no list
 * virtualisation, no pickers, no chapter-wide word maps, and no split-pane
 * resize dragging the note's layout with it. Reading the whole chapter is a
 * deliberate second step, not the price of a tap.
 */
export function VersePreviewSheet() {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const target = useVersePreviewStore((s) => s.target);
  const close = useVersePreviewStore((s) => s.close);
  const translation = useBibleStore((s) => s.translation);
  const setPassage = useBibleStore((s) => s.setPassage);

  const [verses, setVerses] = useState<VerseRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) {
      setVerses([]);
      setError(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const db = await getBibleDb();
        const rows = await getVerses(db, {
          translation,
          bookId: target.bookId,
          chapter: target.chapter,
          verseStart: target.verseStart,
          verseEnd: target.verseEnd ?? target.verseStart,
        });
        if (cancelled) return;
        setVerses(rows);
        // An empty result means the reference parsed but the verse isn't in
        // this translation — say so rather than showing a blank sheet.
        setError(rows.length ? null : 'That verse isn’t in this translation.');
      } catch {
        if (!cancelled) setError('Couldn’t load that verse.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [target, translation]);

  const openFullChapter = () => {
    if (!target) return;
    setPassage(target.bookId, target.chapter, target.verseStart);
    useNoteUiStore.getState().setBottomPaneMode('bible');
    close();
  };

  return (
    <Modal visible={!!target} transparent animationType="fade" onRequestClose={close}>
      <View style={styles.root}>
        <Pressable
          style={[
            styles.scrim,
            { backgroundColor: isDark ? 'rgba(0,0,0,0.45)' : 'rgba(26,22,19,0.22)' },
          ]}
          onPress={close}
          accessibilityLabel="Dismiss"
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderColor: colors.line,
              paddingBottom: Math.max(insets.bottom, 16) + space[3],
            },
          ]}>
          <View style={[styles.handle, { backgroundColor: colors.line }]} />

          <Text style={[styles.ref, { color: colors.accent, fontFamily: fonts.uiMedium }]}>
            {target?.label ?? ''}
            <Text style={{ color: colors.inkMuted }}> · {translation}</Text>
          </Text>

          <ScrollView bounces={false} style={styles.body}>
            {error ? (
              <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui }}>{error}</Text>
            ) : (
              verses.map((v) => (
                <Text
                  key={v.id}
                  style={[
                    styles.verse,
                    { color: colors.ink, fontFamily: fonts.readingItalic },
                  ]}>
                  <Text style={{ fontFamily: fonts.mono, color: colors.accent, fontSize: 11 }}>
                    {v.verse}{' '}
                  </Text>
                  {v.text}
                </Text>
              ))
            )}
          </ScrollView>

          <Pressable
            onPress={openFullChapter}
            style={({ pressed }) => [
              styles.action,
              {
                borderColor: colors.line,
                backgroundColor: pressed ? colors.surfaceSunken : 'transparent',
              },
            ]}>
            <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium, fontSize: 15 }}>
              Read the chapter
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { ...StyleSheet.absoluteFill },
  sheet: {
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space[4],
    paddingTop: space[2],
    maxHeight: '60%',
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: space[3],
    marginTop: 4,
  },
  ref: { ...type.section, marginBottom: space[2] },
  body: { flexGrow: 0 },
  verse: { ...type.reading, marginBottom: space[2] },
  action: {
    marginTop: space[3],
    paddingVertical: 13,
    borderRadius: radius.button,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
  },
});
