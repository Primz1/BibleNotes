import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '@/src/components/EmptyState';
import type { DetectedReference } from '@/src/features/transcription/detectReferences';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space } from '@/src/theme/tokens';

export type TranscriptDestination = 'current' | 'new';

type Props = {
  visible: boolean;
  transcript: string;
  /** Detected once after transcription; never re-parsed here. */
  references: DetectedReference[];
  /** False when there is no open note to append to. */
  canUseCurrentNote: boolean;
  hasAudio: boolean;
  onClose: () => void;
  onAdd: (destination: TranscriptDestination, keepAudio: boolean) => void;
};

/** `reference` is what makes a chunk a link; plain prose carries null. */
type Chunk = { text: string; reference: DetectedReference | null };

/**
 * Split the transcript around detected reference spans so they can be marked
 * in place. Ranges are precomputed with the transcript, so this is a slice
 * walk rather than a parse.
 *
 * The reference travels with its chunk rather than a bare `highlighted` flag:
 * the span is the reader's way *to* the verse, and it cannot open what it
 * cannot name.
 */
export function buildChunks(transcript: string, references: DetectedReference[]): Chunk[] {
  const spans = references
    .filter((r) => {
      const [a, b] = r.charRange;
      return b > a && a >= 0 && b <= transcript.length;
    })
    .sort((a, b) => a.charRange[0] - b.charRange[0]);

  const chunks: Chunk[] = [];
  let cursor = 0;
  for (const reference of spans) {
    const [start, end] = reference.charRange;
    // Overlapping sentences would double-render; keep the first.
    if (start < cursor) continue;
    if (start > cursor) {
      chunks.push({ text: transcript.slice(cursor, start), reference: null });
    }
    chunks.push({ text: transcript.slice(start, end), reference });
    cursor = end;
  }
  if (cursor < transcript.length) {
    chunks.push({ text: transcript.slice(cursor), reference: null });
  }
  return chunks.filter((c) => c.text.length > 0);
}

/**
 * The transcript, read-only, with one way forward.
 *
 * The previous version made you tick individual lines before anything could
 * reach the note — fiddly on a phone, and it meant the note only ever got
 * fragments. Now the whole transcript goes in as editable blocks and the
 * trimming happens in the editor, where the block tools already work.
 */
export function TranscriptSheet({
  visible,
  transcript,
  references,
  canUseCurrentNote,
  hasAudio,
  onClose,
  onAdd,
}: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [destination, setDestination] = useState<TranscriptDestination>(
    canUseCurrentNote ? 'current' : 'new'
  );

  const chunks = useMemo(() => buildChunks(transcript, references), [transcript, references]);
  const highTier = references.filter((r) => r.tier === 'high').length;
  /**
   * The verse the reader has opened from the transcript, if any.
   *
   * Shown here rather than by navigating to the reader: this sheet is a
   * decision point — the whole transcript is about to go somewhere — and
   * leaving it to check a verse would abandon that decision. The text is
   * already on the detection, so opening one costs no read.
   */
  const [openRef, setOpenRef] = useState<DetectedReference | null>(null);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} transparent>
      <View style={[styles.backdrop, { paddingTop: insets.top + space[5] }]}>
        <View
          style={[
            styles.sheet,
            { backgroundColor: colors.bg, paddingBottom: Math.max(insets.bottom, space[4]) },
          ]}>
          <View style={[styles.header, { borderBottomColor: colors.line }]}>
            <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold, fontSize: 17 }}>
              Transcript
            </Text>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close transcript">
              <X size={22} color={colors.inkMuted} strokeWidth={1.75} />
            </Pressable>
          </View>

          {transcript.trim().length === 0 ? (
            <EmptyState
              title="Nothing transcribed yet"
              body="Once this recording is transcribed, the text will appear here."
            />
          ) : (
            <>
              <Text style={[styles.hint, { color: colors.inkFaint, fontFamily: fonts.ui }]}>
                {highTier > 0
                  ? `${highTier} reference${highTier === 1 ? '' : 's'} found. Everything goes into the note, where you can trim it.`
                  : 'The whole transcript goes into the note, where you can trim it.'}
              </Text>

              <ScrollView
                style={styles.body}
                contentContainerStyle={{ paddingBottom: space[4] }}>
                <Text
                  style={{
                    color: colors.ink,
                    fontFamily: fonts.reading,
                    fontSize: 15,
                    lineHeight: 24,
                  }}>
                  {chunks.map((chunk, i) =>
                    chunk.reference ? (
                      // Ink, not a fill: a tinted block over a whole sentence
                      // reads as selection, and the span is a way through to
                      // the verse rather than a highlight. Underline carries
                      // "this is a link" without a second colour.
                      <Text
                        key={i}
                        accessibilityRole="link"
                        accessibilityLabel={`Open ${chunk.reference.label}`}
                        onPress={() => {
                          const next = chunk.reference;
                          setOpenRef((prev) => (prev?.id === next?.id ? null : next));
                        }}
                        style={{
                          color: colors.accent,
                          textDecorationLine: 'underline',
                        }}>
                        {chunk.text}
                      </Text>
                    ) : (
                      <Text key={i}>{chunk.text}</Text>
                    )
                  )}
                </Text>
              </ScrollView>

              {openRef ? (
                <View style={[styles.versePanel, { borderTopColor: colors.line }]}>
                  <View style={styles.verseHead}>
                    <Text
                      style={{
                        color: colors.accent,
                        fontFamily: fonts.uiMedium,
                        fontSize: 13,
                      }}>
                      {openRef.label}
                    </Text>
                    <Pressable
                      onPress={() => setOpenRef(null)}
                      hitSlop={12}
                      accessibilityRole="button"
                      accessibilityLabel="Close verse">
                      <X size={16} color={colors.inkFaint} />
                    </Pressable>
                  </View>
                  <Text
                    style={{
                      color: colors.ink,
                      fontFamily: fonts.reading,
                      fontSize: 15,
                      lineHeight: 23,
                    }}>
                    {openRef.preview}
                  </Text>
                </View>
              ) : null}

              <View style={[styles.footer, { borderTopColor: colors.line }]}>
                <View style={[styles.segment, { backgroundColor: colors.surfaceSunken }]}>
                  <DestinationTab
                    label="This note"
                    active={destination === 'current'}
                    disabled={!canUseCurrentNote}
                    onPress={() => setDestination('current')}
                  />
                  <DestinationTab
                    label="New note"
                    active={destination === 'new'}
                    onPress={() => setDestination('new')}
                  />
                </View>

                <Pressable
                  onPress={() => onAdd(destination, false)}
                  style={({ pressed }) => [
                    styles.primary,
                    { backgroundColor: colors.ink, opacity: pressed ? 0.85 : 1 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Add the transcript to the note">
                  <Text style={{ color: colors.bg, fontFamily: fonts.uiMedium }}>
                    Add to note
                  </Text>
                </Pressable>

                {hasAudio ? (
                  <Pressable
                    onPress={() => onAdd(destination, true)}
                    style={({ pressed }) => [styles.secondary, { opacity: pressed ? 0.6 : 1 }]}
                    accessibilityRole="button"
                    accessibilityLabel="Add the transcript and keep the recording">
                    <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium, fontSize: 13 }}>
                      Add &amp; keep audio
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

function DestinationTab({
  label,
  active,
  disabled,
  onPress,
}: {
  label: string;
  active: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      accessibilityRole="tab"
      accessibilityState={{ selected: active, disabled: !!disabled }}
      style={[
        styles.segmentItem,
        active
          ? { backgroundColor: colors.surface, borderColor: colors.line }
          : { borderColor: 'transparent' },
        disabled ? { opacity: 0.4 } : null,
      ]}>
      <Text
        style={{
          color: active ? colors.ink : colors.inkMuted,
          fontFamily: active ? fonts.uiSemiBold : fonts.ui,
          fontSize: 13,
        }}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(26,22,19,0.35)' },
  sheet: {
    flex: 1,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space[5],
    paddingVertical: space[4],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  hint: {
    paddingHorizontal: space[5],
    paddingTop: space[3],
    paddingBottom: space[2],
    fontSize: 13,
  },
  body: { flex: 1, paddingHorizontal: space[5] },
  footer: {
    paddingHorizontal: space[5],
    paddingTop: space[3],
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: space[2],
  },
  // No fill and no card: the verse is Scripture arriving in place, and a
  // panel that announces itself would compete with the transcript above it.
  versePanel: {
    paddingHorizontal: space[5],
    paddingTop: space[3],
    paddingBottom: space[1],
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: space[2],
  },
  verseHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  segment: {
    flexDirection: 'row',
    borderRadius: radius.pill,
    padding: 3,
    gap: 2,
  },
  segmentItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  primary: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    borderRadius: radius.button,
  },
  secondary: { alignItems: 'center', paddingVertical: 8 },
});
