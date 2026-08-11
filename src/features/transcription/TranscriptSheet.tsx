import { useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Check, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '@/src/components/EmptyState';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space } from '@/src/theme/tokens';
import { joinLines, splitTranscript } from './transcriptLines';

type Props = {
  visible: boolean;
  transcript: string;
  onClose: () => void;
  /** Called with the text to add to the note. */
  onInsert: (text: string) => void;
};

/**
 * The full transcript, readable and usable.
 *
 * Previously a recording only ever showed the first 120 characters, so there
 * was no way to read what was said or get any of it into the note. This shows
 * the whole thing and lets you take all of it or just the lines worth keeping.
 */
export function TranscriptSheet({ visible, transcript, onClose, onInsert }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const lines = useMemo(() => splitTranscript(transcript), [transcript]);
  const picking = selected.size > 0;

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const close = () => {
    setSelected(new Set());
    onClose();
  };

  const insert = (all: boolean) => {
    const chosen = all ? lines : lines.filter((l) => selected.has(l.id));
    const text = joinLines(chosen);
    if (text) onInsert(text);
    close();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close} transparent>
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
              onPress={close}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close transcript">
              <X size={22} color={colors.inkMuted} strokeWidth={1.75} />
            </Pressable>
          </View>

          <Text style={[styles.hint, { color: colors.inkFaint, fontFamily: fonts.ui }]}>
            {picking
              ? `${selected.size} selected`
              : 'Tap any line to pick just that part, or add it all.'}
          </Text>

          {lines.length === 0 ? (
            <EmptyState
              title="Nothing transcribed yet"
              body="Once this recording is transcribed, the text will appear here."
            />
          ) : (
            <FlashList
              data={lines}
              keyExtractor={(l) => l.id}
              contentContainerStyle={styles.list}
              renderItem={({ item }) => {
                const on = selected.has(item.id);
                return (
                  <Pressable
                    onPress={() => toggle(item.id)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    style={({ pressed }) => [
                      styles.line,
                      {
                        borderBottomColor: colors.line,
                        backgroundColor: on ? colors.surfaceSunken : 'transparent',
                        opacity: pressed ? 0.75 : 1,
                      },
                    ]}>
                    <View
                      style={[
                        styles.tick,
                        {
                          borderColor: on ? colors.ink : colors.inkFaint,
                          backgroundColor: on ? colors.ink : 'transparent',
                        },
                      ]}>
                      {on ? <Check size={12} color={colors.bg} strokeWidth={3} /> : null}
                    </View>
                    <Text
                      style={{
                        flex: 1,
                        color: colors.ink,
                        fontFamily: fonts.reading,
                        fontSize: 15,
                        lineHeight: 23,
                      }}>
                      {item.text}
                    </Text>
                  </Pressable>
                );
              }}
            />
          )}

          {lines.length > 0 ? (
            <View style={[styles.actions, { borderTopColor: colors.line }]}>
              <Pressable
                onPress={() => insert(false)}
                disabled={!picking}
                style={[styles.btn, { opacity: picking ? 1 : 0.4 }]}
                accessibilityRole="button"
                accessibilityLabel="Add selected lines to note">
                <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium }}>
                  Add selected{picking ? ` (${selected.size})` : ''}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => insert(true)}
                style={[styles.btn, styles.primary, { backgroundColor: colors.ink }]}
                accessibilityRole="button"
                accessibilityLabel="Add the whole transcript to note">
                <Text style={{ color: colors.bg, fontFamily: fonts.uiMedium }}>Add all</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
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
  list: { paddingHorizontal: space[5], paddingBottom: space[4] },
  line: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[3],
    paddingVertical: 12,
    paddingHorizontal: space[2],
    borderRadius: radius.input,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tick: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1.6,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 3,
  },
  actions: {
    flexDirection: 'row',
    gap: space[3],
    paddingHorizontal: space[5],
    paddingTop: space[3],
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  btn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: radius.button,
  },
  primary: {},
});
