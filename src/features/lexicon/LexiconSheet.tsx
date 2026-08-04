import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getBibleDb } from '@/src/database/bible';
import {
  countConcordance,
  getConcordance,
  type ConcordanceHit,
} from '@/src/database/bible/queries';
import { getInterlinearDb } from '@/src/database/interlinear';
import {
  countWordOccurrences,
  getWordOccurrences,
} from '@/src/database/interlinear/queries';
import { useBibleStore } from '@/src/features/bible/store';
import { useLexiconStore } from '@/src/features/lexicon/store';
import { openStudyForStrongs } from '@/src/features/study/StudyPanel';
import { useStudyLaunchStore } from '@/src/features/study/studyLaunchStore';
import { useNoteUiStore } from '@/src/features/notes/noteUiStore';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space, type } from '@/src/theme/tokens';
import { formatReference } from '@/src/utils/bookNames';

type Hit = {
  bookId: number;
  chapter: number;
  verse: number;
  text: string;
  key: string;
};

export function LexiconSheet() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const visible = useLexiconStore((s) => s.visible);
  const entry = useLexiconStore((s) => s.entry);
  const word = useLexiconStore((s) => s.word);
  const close = useLexiconStore((s) => s.close);
  const setPassage = useBibleStore((s) => s.setPassage);
  const setTranslation = useBibleStore((s) => s.setTranslation);

  const [hits, setHits] = useState<Hit[]>([]);
  const [total, setTotal] = useState(0);
  const [loadingHits, setLoadingHits] = useState(false);

  useEffect(() => {
    if (!visible || !entry?.number) {
      setHits([]);
      setTotal(0);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoadingHits(true);
      try {
        // Prefer interlinear token concordance (original-language word map).
        try {
          const idb = await getInterlinearDb();
          const [rows, count] = await Promise.all([
            getWordOccurrences(idb, entry.number, 60),
            countWordOccurrences(idb, entry.number),
          ]);
          if (!cancelled && rows.length) {
            setHits(
              rows.map((r) => ({
                bookId: r.bookId,
                chapter: r.chapter,
                verse: r.verse,
                text: r.text,
                key: r.tokenId,
              }))
            );
            setTotal(count);
            return;
          }
        } catch {
          // fall through to BSB English concordance
        }

        const db = await getBibleDb();
        const [rows, count] = await Promise.all([
          getConcordance(db, entry.number, { translation: 'BSB', limit: 60 }),
          countConcordance(db, entry.number, 'BSB'),
        ]);
        if (!cancelled) {
          setHits(
            rows.map((r: ConcordanceHit) => ({
              bookId: r.bookId,
              chapter: r.chapter,
              verse: r.verse,
              text: r.text,
              key: `${r.verseId}-${r.matchedWord}`,
            }))
          );
          setTotal(count);
        }
      } finally {
        if (!cancelled) setLoadingHits(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, entry?.number]);

  const goToHit = (hit: Hit) => {
    setTranslation('BSB');
    setPassage(hit.bookId, hit.chapter);
    close();
    router.push('/(tabs)/bible');
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
      <Pressable
        style={[styles.backdrop, { paddingTop: insets.top + space[3] }]}
        onPress={close}>
        <Pressable
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderColor: colors.line,
              paddingBottom: Math.max(insets.bottom, 20),
              maxHeight: '100%',
            },
          ]}
          onPress={(e) => e.stopPropagation()}>
          <View style={[styles.handle, { backgroundColor: colors.line }]} />
          <ScrollView
            bounces
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <Text style={[styles.lemma, { color: colors.ink, fontFamily: fonts.reading }]}>
              {entry?.lemma || word || 'Word study'}
            </Text>
            {entry?.transliteration ? (
              <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, marginTop: 4 }}>
                {entry.transliteration}
              </Text>
            ) : null}
            {entry?.number ? (
              <View style={[styles.chip, { backgroundColor: colors.accentTint }]}>
                <Text style={{ color: colors.accent, fontFamily: fonts.mono, fontSize: 12 }}>
                  {entry.number}
                </Text>
              </View>
            ) : null}
            {entry?.number ? (
              <Pressable
                onPress={() => {
                  const number = entry.number;
                  close();
                  openStudyForStrongs(number);
                  const noteId = useNoteUiStore.getState().currentNoteId;
                  if (noteId) {
                    router.push(`/note/${noteId}`);
                  } else {
                    useStudyLaunchStore.getState().requestStudy(number, { openSearch: true });
                    router.push('/(tabs)/search');
                  }
                }}
                style={[styles.studyBtn, { borderColor: colors.line, backgroundColor: colors.surfaceSunken }]}>
                <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold }}>
                  Study this word
                </Text>
                <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, fontSize: 12, marginTop: 2 }}>
                  Open root study for every tagged verse
                </Text>
              </Pressable>
            ) : null}
            <Text
              style={[
                styles.def,
                { color: colors.ink, fontFamily: fonts.reading, marginTop: space[4] },
              ]}>
              {entry?.definition || 'No lexicon entry for this word offline.'}
            </Text>
            {entry?.language ? (
              <Text
                style={{ marginTop: space[3], color: colors.inkFaint, fontFamily: fonts.uiMedium }}>
                {entry.language === 'greek' ? 'Greek' : 'Hebrew'}
              </Text>
            ) : null}

            {entry?.number ? (
              <View style={{ marginTop: space[5] }}>
                <Text
                  style={{
                    color: colors.inkMuted,
                    fontFamily: fonts.uiMedium,
                    fontSize: 12,
                    letterSpacing: 0.6,
                  }}>
                  CONCORDANCE
                  {total ? ` · ${total}×` : ''}
                </Text>
                {loadingHits ? (
                  <ActivityIndicator color={colors.inkMuted} style={{ marginTop: 16 }} />
                ) : hits.length === 0 ? (
                  <Text
                    style={{
                      marginTop: 10,
                      color: colors.inkFaint,
                      fontFamily: fonts.ui,
                    }}>
                    No tagged occurrences offline for this Strong&apos;s number.
                  </Text>
                ) : (
                  <View style={{ marginTop: 8 }}>
                    {hits.map((hit) => (
                      <Pressable
                        key={hit.key}
                        onPress={() => goToHit(hit)}
                        style={[styles.hit, { borderBottomColor: colors.line }]}>
                        <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>
                          {formatReference(hit.bookId, hit.chapter, hit.verse)}
                        </Text>
                        <Text
                          numberOfLines={2}
                          style={{
                            marginTop: 3,
                            color: colors.inkMuted,
                            fontFamily: fonts.reading,
                            fontSize: 15,
                            lineHeight: 22,
                          }}>
                          {hit.text}
                        </Text>
                      </Pressable>
                    ))}
                    {total > hits.length ? (
                      <Text
                        style={{
                          marginTop: 8,
                          color: colors.inkFaint,
                          fontFamily: fonts.ui,
                          fontSize: 12,
                        }}>
                        Showing {hits.length} of {total}
                      </Text>
                    ) : null}
                  </View>
                )}
              </View>
            ) : null}

            <Pressable onPress={close} style={{ marginTop: space[5], marginBottom: space[2] }}>
              <Text
                style={{ color: colors.accent, fontFamily: fonts.uiMedium, textAlign: 'center' }}>
                Close
              </Text>
            </Pressable>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(26,22,19,0.35)',
  },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space[5],
    paddingTop: 12,
    minHeight: 280,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    marginBottom: 16,
  },
  lemma: {
    fontSize: 28,
    lineHeight: 34,
  },
  chip: {
    alignSelf: 'flex-start',
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.chip,
  },
  studyBtn: {
    marginTop: space[4],
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.button,
    borderWidth: StyleSheet.hairlineWidth,
  },
  def: {
    ...type.reading,
  },
  hit: {
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
