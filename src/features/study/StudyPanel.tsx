import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { FlashList, type ListRenderItemInfo } from '@shopify/flash-list';
import { Check, Search as SearchIcon, X } from 'lucide-react-native';

import * as Sentry from '@sentry/react-native';

import { EmptyState } from '@/src/components/EmptyState';
import { VerseListSkeleton } from '@/src/components/Skeleton';
import { userFacingError } from '@/src/utils/userFacingError';
import { getBibleDb } from '@/src/database/bible';
import type { StrongsEntry } from '@/src/database/bible/queries';
import { getStrongs } from '@/src/database/bible/queries';
import {
  countRootStudy,
  getEnglishToStrongsBridge,
  getStrongsCoverage,
  resolveTransliteration,
  searchEnglishStudy,
  searchRootStudy,
  STUDY_TRANSLATION,
  type BridgeHit,
  type StrongsCoverage,
  type StudyVerse,
} from '@/src/database/bible/studyQueries';
import { useBasketStore } from '@/src/features/study/basketStore';
import { StudyComposer } from '@/src/features/study/StudyComposer';
import {
  undoBasketInsert,
  type InsertResult,
} from '@/src/features/study/insertBasket';
import { UndoToast } from '@/src/features/study/UndoToast';
import { useStudyLaunchStore } from '@/src/features/study/studyLaunchStore';
import { TopicBrowser } from '@/src/features/study/TopicBrowser';
import { useNoteUiStore } from '@/src/features/notes/noteUiStore';
import type { Block, EditorDocument } from '@/src/types/blocks';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space } from '@/src/theme/tokens';
import { formatReference, getBookById } from '@/src/utils/bookNames';

type StudyMode = 'idle' | 'english' | 'root';

type Row =
  | { kind: 'coverage'; id: string }
  | { kind: 'headerCard'; id: string }
  | { kind: 'bridge'; id: string }
  | { kind: 'group'; id: string; label: string }
  | { kind: 'verse'; id: string; verse: StudyVerse };

type Props = {
  compact?: boolean;
  noteId?: string;
  /** Seed a root study (from lexicon / reader). */
  initialStrongs?: string | null;
  initialQuery?: string | null;
  onAppendBlocks?: (blocks: Block[]) => void;
  /** Restore note document after undo (live editor). */
  onRestoreDocument?: (doc: EditorDocument) => void;
  liveDocument?: EditorDocument | null;
};

const STRONGS_RE = /^[GH]\d+$/i;

function emphasizeTerm(text: string, term: string, ink: string, muted: string) {
  if (!term.trim()) {
    return <Text style={{ color: muted, fontFamily: fonts.reading, fontSize: 15, lineHeight: 22 }}>{text}</Text>;
  }
  const needle = term.trim().split(/\s+/)[0] ?? '';
  if (needle.length < 2) {
    return <Text style={{ color: muted, fontFamily: fonts.reading, fontSize: 15, lineHeight: 22 }}>{text}</Text>;
  }
  const re = new RegExp(`(${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig');
  const parts = text.split(re);
  return (
    <Text style={{ color: muted, fontFamily: fonts.reading, fontSize: 15, lineHeight: 22 }}>
      {parts.map((part, i) =>
        part.toLowerCase() === needle.toLowerCase() ? (
          <Text key={`${i}-${part}`} style={{ color: ink, fontFamily: fonts.readingMedium }}>
            {part}
          </Text>
        ) : (
          <Text key={`${i}-${part}`}>{part}</Text>
        )
      )}
    </Text>
  );
}

export function StudyPanel({
  compact,
  noteId,
  initialStrongs,
  initialQuery,
  onAppendBlocks,
  onRestoreDocument,
  liveDocument,
}: Props) {
  const { colors } = useTheme();
  const [query, setQuery] = useState(initialQuery ?? initialStrongs ?? '');
  const [mode, setMode] = useState<StudyMode>('idle');
  const [loading, setLoading] = useState(false);
  const [studyError, setStudyError] = useState<string | null>(null);
  const [verses, setVerses] = useState<StudyVerse[]>([]);
  const [bridge, setBridge] = useState<BridgeHit[]>([]);
  const [entry, setEntry] = useState<StrongsEntry | null>(null);
  const [occurrenceCount, setOccurrenceCount] = useState(0);
  const [coverage, setCoverage] = useState<StrongsCoverage | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [undo, setUndo] = useState<InsertResult | null>(null);
  const [englishTerm, setEnglishTerm] = useState('');
  /**
   * Which study surface is showing. Topics (Nave's index) leads because it is
   * the browsable one — you can open it knowing nothing, whereas word study
   * needs you to already have a word in mind.
   */
  const [branch, setBranch] = useState<'topics' | 'words'>('topics');

  const items = useBasketStore((s) => s.items);
  const toggleRef = useBasketStore((s) => s.toggleRef);
  const clearBasket = useBasketStore((s) => s.clear);
  const basketHas = useBasketStore((s) => s.hasRef);
  const currentNoteId = useNoteUiStore((s) => s.currentNoteId);
  const setBottomPaneMode = useNoteUiStore((s) => s.setBottomPaneMode);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const db = await getBibleDb();
      const cov = await getStrongsCoverage(db);
      if (!cancelled) setCoverage(cov);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const runStudy = useCallback(async (raw: string) => {
    const q = raw.trim();
    if (!q) {
      setMode('idle');
      setVerses([]);
      setBridge([]);
      setEntry(null);
      return;
    }

    setLoading(true);
    setStudyError(null);
    try {
      const db = await getBibleDb();

      if (STRONGS_RE.test(q)) {
        const number = q.toUpperCase();
        const [strongs, rows, count] = await Promise.all([
          getStrongs(db, number),
          searchRootStudy(db, number),
          countRootStudy(db, number),
        ]);
        setMode('root');
        setEntry(strongs);
        setVerses(rows);
        setBridge([]);
        setOccurrenceCount(count);
        setEnglishTerm('');
        return;
      }

      const translit = await resolveTransliteration(db, q);
      if (translit && !/\s/.test(q) && q.length >= 3) {
        const [rows, count] = await Promise.all([
          searchRootStudy(db, translit.number),
          countRootStudy(db, translit.number),
        ]);
        setMode('root');
        setEntry(translit);
        setVerses(rows);
        setBridge([]);
        setOccurrenceCount(count);
        setEnglishTerm('');
        return;
      }

      const rows = await searchEnglishStudy(db, q);
      const ids = rows.map((v) => v.id);
      // Bridge only needs a sample of matching verse ids for performance.
      const bridgeHits = await getEnglishToStrongsBridge(db, q, ids.slice(0, 200));
      setMode('english');
      setEntry(null);
      setVerses(rows);
      setBridge(bridgeHits);
      setOccurrenceCount(rows.length);
      setEnglishTerm(q.split(/\s+/)[0] ?? q);
    } catch (e) {
      if (__DEV__) console.error(e);
      Sentry.captureException(e);
      setVerses([]);
      setBridge([]);
      setEntry(null);
      setOccurrenceCount(0);
      setStudyError(userFacingError(e, 'Couldn’t finish that word study.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialStrongs) {
      setQuery(initialStrongs);
      setBranch('words');
    }
  }, [initialStrongs]);

  useEffect(() => {
    return subscribeStudyLaunch((strongs) => {
      setQuery(strongs);
      setBranch('words');
    });
  }, []);

  useEffect(() => {
    const pending = useStudyLaunchStore.getState().consumePendingStrongs();
    if (pending) {
      setQuery(pending);
      setBranch('words');
    }
  }, []);

  // Also react if a launch arrives while this panel is already mounted.
  const pendingStrongs = useStudyLaunchStore((s) => s.pendingStrongs);
  useEffect(() => {
    if (!pendingStrongs) return;
    const value = useStudyLaunchStore.getState().consumePendingStrongs();
    if (value) {
      setQuery(value);
      setBranch('words');
    }
  }, [pendingStrongs]);

  useEffect(() => {
    const handle = setTimeout(() => {
      void runStudy(query);
    }, 160);
    return () => clearTimeout(handle);
  }, [query, runStudy]);

  const openRoot = (strongsNumber: string) => {
    setQuery(strongsNumber);
  };

  const sourceMeta = useMemo(() => {
    if (mode === 'root' && entry) {
      return {
        strongsNumber: entry.number,
        lemma: entry.lemma,
        transliteration: entry.transliteration,
        count: occurrenceCount,
      };
    }
    if (mode === 'english' && englishTerm) {
      return { englishQuery: englishTerm };
    }
    return undefined;
  }, [mode, entry, occurrenceCount, englishTerm]);

  const data: Row[] = useMemo(() => {
    const rows: Row[] = [];
    if (mode === 'idle') {
      rows.push({ kind: 'coverage', id: 'coverage' });
      return rows;
    }
    if (mode === 'root' && entry) {
      rows.push({ kind: 'headerCard', id: 'header' });
    }
    if (mode === 'english' && bridge.length) {
      rows.push({ kind: 'bridge', id: 'bridge' });
    }

    let lastGroup = '';
    for (const v of verses) {
      const book = getBookById(v.book_id);
      const testament = book?.testament === 'OT' ? 'Old Testament' : 'New Testament';
      const group = `${testament} · ${book?.name ?? `Book ${v.book_id}`}`;
      if (group !== lastGroup) {
        rows.push({ kind: 'group', id: `g-${v.book_id}-${testament}`, label: group });
        lastGroup = group;
      }
      rows.push({ kind: 'verse', id: `v-${v.id}`, verse: v });
    }
    return rows;
  }, [mode, entry, bridge, verses]);

  const getItemType = (item: Row) => item.kind;

  const renderItem = ({ item }: ListRenderItemInfo<Row>) => {
    if (item.kind === 'coverage') {
      const otPct = coverage
        ? Math.round((coverage.otTagged / Math.max(1, coverage.otTotal)) * 100)
        : null;
      const ntPct = coverage
        ? Math.round((coverage.ntTagged / Math.max(1, coverage.ntTotal)) * 100)
        : null;
      return (
        <View style={{ padding: space[4], gap: space[3] }}>
          <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold, fontSize: 16 }}>
            Word study
          </Text>
          <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, lineHeight: 22 }}>
            Search an English word, a transliteration (agape), or a Strong&apos;s number (G26).
            Root study uses {STUDY_TRANSLATION} tagging
            {otPct != null && ntPct != null
              ? ` — about ${otPct}% of OT and ${ntPct}% of NT verses are tagged`
              : ''}
            . Untagged verses won&apos;t appear in root results.
          </Text>
        </View>
      );
    }

    if (item.kind === 'headerCard' && entry) {
      return (
        <View
          style={[
            styles.headerCard,
            { backgroundColor: colors.surfaceSunken, borderColor: colors.line },
          ]}>
          <Text style={{ color: colors.ink, fontFamily: fonts.reading, fontSize: 26, lineHeight: 32 }}>
            {entry.lemma || entry.number}
          </Text>
          {entry.transliteration ? (
            <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, marginTop: 4 }}>
              {entry.transliteration}
            </Text>
          ) : null}
          <View style={[styles.chip, { backgroundColor: colors.accentTint }]}>
            <Text style={{ color: colors.accent, fontFamily: fonts.mono, fontSize: 12 }}>
              {entry.number}
            </Text>
          </View>
          {entry.definition ? (
            <Text
              numberOfLines={compact ? 4 : 8}
              style={{
                marginTop: space[3],
                color: colors.ink,
                fontFamily: fonts.reading,
                lineHeight: 24,
              }}>
              {entry.definition}
            </Text>
          ) : null}
          <Text style={{ marginTop: space[3], color: colors.inkFaint, fontFamily: fonts.uiMedium }}>
            {occurrenceCount} occurrence{occurrenceCount === 1 ? '' : 's'} · {STUDY_TRANSLATION}
          </Text>
        </View>
      );
    }

    if (item.kind === 'bridge') {
      return (
        <View style={{ paddingHorizontal: space[4], paddingVertical: space[3] }}>
          <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, marginBottom: 8 }}>
            “{englishTerm}” translates:
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {bridge.map((b) => (
              <Pressable
                key={b.strongsNumber}
                onPress={() => openRoot(b.strongsNumber)}
                style={[
                  styles.bridgeChip,
                  { borderColor: colors.line, backgroundColor: colors.surface },
                ]}>
                <Text style={{ color: colors.ink, fontFamily: fonts.readingMedium, fontSize: 14 }}>
                  {b.lemma || b.strongsNumber}
                </Text>
                {b.transliteration ? (
                  <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, fontSize: 12 }}>
                    {' '}
                    {b.transliteration}
                  </Text>
                ) : null}
                <Text style={{ color: colors.accent, fontFamily: fonts.mono, fontSize: 11 }}>
                  {' '}
                  ({b.strongsNumber}) · {b.count}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={{ marginTop: 8, color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 11 }}>
            Approximate word forms — a discovery aid, not a complete concordance.
          </Text>
        </View>
      );
    }

    if (item.kind === 'group') {
      return (
        <Text
          style={{
            paddingHorizontal: space[4],
            paddingTop: space[4],
            paddingBottom: 6,
            color: colors.inkMuted,
            fontFamily: fonts.uiMedium,
            fontSize: 12,
            letterSpacing: 0.5,
          }}>
          {item.label.toUpperCase()}
        </Text>
      );
    }

    if (item.kind !== 'verse') return null;

    const v = item.verse;
    const selected = basketHas({ bookId: v.book_id, chapter: v.chapter, verse: v.verse });
    return (
      <Pressable
        onPress={() =>
          toggleRef(
            { bookId: v.book_id, chapter: v.chapter, verse: v.verse },
            sourceMeta
          )
        }
        style={[styles.verseRow, { borderBottomColor: colors.line }]}>
        <View
          style={[
            styles.check,
            {
              borderColor: selected ? colors.accent : colors.line,
            },
          ]}>
          {selected ? <Check size={14} color={colors.accent} strokeWidth={2.4} /> : null}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>
            {formatReference(v.book_id, v.chapter, v.verse)}
          </Text>
          <View style={{ marginTop: 4 }}>
            {emphasizeTerm(v.text, englishTerm || v.matchedWord || '', colors.ink, colors.inkMuted)}
          </View>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <View
        style={[
          styles.searchRow,
          { borderColor: colors.line, backgroundColor: colors.surface },
        ]}>
        <SearchIcon size={16} color={colors.inkMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={branch === 'topics' ? 'fear · prayer · faith' : 'love · agape · G26'}
          placeholderTextColor={colors.inkFaint}
          autoCapitalize="none"
          autoCorrect={false}
          style={{
            flex: 1,
            color: colors.ink,
            fontFamily: fonts.ui,
            fontSize: 15,
            paddingVertical: 8,
          }}
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={8}>
            <X size={16} color={colors.inkMuted} />
          </Pressable>
        ) : null}
      </View>

      {/* Topics vs Words. Underline tabs rather than pills or a segmented
          control, matching the search header one level up. */}
      <View style={[styles.branchRow, { borderBottomColor: colors.line }]}>
        {(['topics', 'words'] as const).map((b) => {
          const active = branch === b;
          return (
            <Pressable
              key={b}
              onPress={() => setBranch(b)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              style={styles.branchTab}>
              <Text
                style={{
                  color: active ? colors.ink : colors.inkMuted,
                  fontFamily: active ? fonts.uiSemiBold : fonts.uiMedium,
                  fontSize: 14,
                }}>
                {b === 'topics' ? 'Topics' : 'Words'}
              </Text>
              <View
                style={[
                  styles.branchUnderline,
                  { backgroundColor: active ? colors.accent : 'transparent' },
                ]}
              />
            </Pressable>
          );
        })}
      </View>

      {branch === 'topics' ? <TopicBrowser query={query} /> : null}

      {branch === 'words' && mode !== 'idle' ? (
        <Text
          style={{
            paddingHorizontal: space[4],
            paddingBottom: 4,
            color: colors.inkFaint,
            fontFamily: fonts.uiMedium,
            fontSize: 12,
          }}>
          {loading
            ? 'Searching…'
            : `${occurrenceCount} result${occurrenceCount === 1 ? '' : 's'}${
                mode === 'english' ? ` · ${STUDY_TRANSLATION}` : ''
              }`}
        </Text>
      ) : null}

      {branch === 'words' ? (
        studyError ? (
          <Pressable onPress={() => void runStudy(query)}>
            <EmptyState title="Study didn’t finish" body={`${studyError} Tap to try again.`} />
          </Pressable>
        ) : loading && !verses.length ? (
          // Verse-shaped so results settle in place rather than replacing a spinner.
          <View style={styles.skeletonPad}>
            <VerseListSkeleton rows={4} />
          </View>
        ) : (
          <FlashList
            data={data}
            keyExtractor={(row) => row.id}
            renderItem={renderItem}
            getItemType={getItemType}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: items.length ? 88 : space[6] }}
          />
        )
      ) : null}

      {items.length > 0 ? (
        <View
          style={[
            styles.basketBar,
            { backgroundColor: colors.surface, borderColor: colors.line },
          ]}>
          <Pressable onPress={clearBasket} hitSlop={8}>
            <Text style={{ color: colors.inkMuted, fontFamily: fonts.uiMedium }}>Clear</Text>
          </Pressable>
          <Text style={{ color: colors.ink, fontFamily: fonts.ui, flex: 1, textAlign: 'center' }}>
            {items.length} in basket
            {!currentNoteId && !noteId ? ' · no active note' : ''}
          </Text>
          <Pressable onPress={() => setComposerOpen(true)} hitSlop={4}>
            <Text style={{ color: colors.accent, fontFamily: fonts.uiSemiBold }}>
              Add {items.length} to note
            </Text>
          </Pressable>
        </View>
      ) : null}

      <StudyComposer
        visible={composerOpen}
        onClose={() => setComposerOpen(false)}
        liveDocument={liveDocument}
        onLiveAppend={onAppendBlocks}
        onInserted={(result) => {
          setUndo(result);
          if (result.createdNote) {
            // Keep study pane; destination is now the new note.
            setBottomPaneMode('study');
          }
        }}
      />

      <UndoToast
        visible={!!undo}
        message={
          undo
            ? `Added ${undo.insertedBlockIds.length} to ${undo.noteTitle || 'note'}`
            : ''
        }
        onUndo={() => {
          if (!undo) return;
          const snapshot = undo;
          setUndo(null);
          void undoBasketInsert(snapshot).then(() => {
            onRestoreDocument?.(snapshot.previousContent);
          });
        }}
        onDismiss={() => setUndo(null)}
      />
    </View>
  );
}

/** Navigate from lexicon: open study pane with a Strong's number. */
export function openStudyForStrongs(strongsNumber: string) {
  useStudyLaunchStore.getState().requestStudy(strongsNumber);
  useNoteUiStore.getState().setBottomPaneMode('study');
  studyLaunchListeners.forEach((fn) => fn(strongsNumber.trim().toUpperCase()));
}

type StudyLaunchFn = (strongs: string) => void;
const studyLaunchListeners = new Set<StudyLaunchFn>();

export function subscribeStudyLaunch(fn: StudyLaunchFn) {
  studyLaunchListeners.add(fn);
  return () => {
    studyLaunchListeners.delete(fn);
  };
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0 },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: space[4],
    marginTop: space[3],
    marginBottom: space[2],
    paddingHorizontal: 12,
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
  },
  headerCard: {
    marginHorizontal: space[4],
    marginTop: space[2],
    marginBottom: space[2],
    padding: space[4],
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chip: {
    alignSelf: 'flex-start',
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.chip,
  },
  bridgeChip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.chip,
    borderWidth: StyleSheet.hairlineWidth,
  },
  verseRow: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: space[4],
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  check: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  basketBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: space[4],
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  branchRow: {
    flexDirection: 'row',
    paddingHorizontal: space[4],
    marginBottom: space[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  branchTab: { flex: 1, alignItems: 'center', paddingTop: 6, gap: 6 },
  branchUnderline: { height: 2, alignSelf: 'stretch', marginHorizontal: space[4] },
  skeletonPad: { paddingHorizontal: space[5], paddingTop: space[2] },
});
