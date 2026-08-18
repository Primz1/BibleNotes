import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  computeStorageBreakdown,
  formatBytes,
  runManualClearCache,
  type StorageBreakdown,
} from '@/src/lib/storage/cleanup';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space, type } from '@/src/theme/tokens';

type ClearState =
  | { phase: 'idle' }
  | { phase: 'clearing' }
  | { phase: 'done'; freedBytes: number };

export default function StorageScreen() {
  const { colors } = useTheme();
  const router = useRouter();

  const [breakdown, setBreakdown] = useState<StorageBreakdown | null>(null);
  const [clear, setClear] = useState<ClearState>({ phase: 'idle' });

  const refresh = useCallback(() => {
    // Defer off the interaction so the screen paints its skeleton first.
    const handle = setTimeout(() => {
      try {
        setBreakdown(computeStorageBreakdown());
      } catch {
        setBreakdown({ recordingsBytes: 0, studyBibleBytes: 0, cacheBytes: 0, totalBytes: 0 });
      }
    }, 0);
    return () => clearTimeout(handle);
  }, []);

  useEffect(() => refresh(), [refresh]);

  const onClearCache = useCallback(async () => {
    setClear({ phase: 'clearing' });
    try {
      const result = await runManualClearCache();
      setClear({ phase: 'done', freedBytes: result.freedBytes });
    } catch {
      setClear({ phase: 'idle' });
    }
    refresh();
  }, [refresh]);

  const loading = breakdown === null;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.ink, fontFamily: fonts.uiSemiBold }]}>
          Storage
        </Text>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium }}>Done</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: space[8] }}>
        <Text
          style={[styles.intro, { color: colors.inkMuted, fontFamily: fonts.ui }]}>
          A breakdown of what Church Notes is storing on this device.
        </Text>

        <View style={styles.list}>
          {loading ? (
            <>
              <SkeletonRow color={colors.surfaceSunken} />
              <SkeletonRow color={colors.surfaceSunken} />
              <SkeletonRow color={colors.surfaceSunken} />
            </>
          ) : (
            <>
              <BreakdownRow
                label="Recordings"
                caption="Your sermon recordings. Kept safe — never cleared here."
                value={formatBytes(breakdown.recordingsBytes)}
                lineColor={colors.line}
                ink={colors.ink}
                muted={colors.inkMuted}
                faint={colors.inkFaint}
              />
              <BreakdownRow
                label="Study & Bible data"
                caption="Bundled scripture and any downloaded study data. Fixed."
                value={formatBytes(breakdown.studyBibleBytes)}
                lineColor={colors.line}
                ink={colors.ink}
                muted={colors.inkMuted}
                faint={colors.inkFaint}
              />
              <BreakdownRow
                label="Cache & temporary files"
                caption="Rebuildable scratch files. Safe to clear."
                value={formatBytes(breakdown.cacheBytes)}
                lineColor={colors.line}
                ink={colors.ink}
                muted={colors.inkMuted}
                faint={colors.inkFaint}
              />
              <View style={[styles.row, styles.totalRow, { borderColor: colors.line }]}>
                <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold, fontSize: 15 }}>
                  Total
                </Text>
                <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold, fontSize: 15 }}>
                  {formatBytes(breakdown.totalBytes)}
                </Text>
              </View>
            </>
          )}
        </View>

        <View style={styles.actionBlock}>
          <Pressable
            onPress={() => void onClearCache()}
            disabled={loading || clear.phase === 'clearing'}
            hitSlop={8}
            style={styles.action}>
            <Text
              style={{
                color: clear.phase === 'clearing' ? colors.inkMuted : colors.ink,
                fontFamily: fonts.uiSemiBold,
                fontSize: 15,
              }}>
              {clear.phase === 'clearing' ? 'Clearing…' : 'Clear cache'}
            </Text>
          </Pressable>
          <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 12, marginTop: 6 }}>
            Frees up temporary files. Your notes, recordings, and Bible data are not affected.
          </Text>
          {clear.phase === 'done' ? (
            <Text
              style={{
                color: colors.inkMuted,
                fontFamily: fonts.uiMedium,
                fontSize: 13,
                marginTop: 10,
              }}>
              {clear.freedBytes > 0
                ? `Freed ${formatBytes(clear.freedBytes)}.`
                : 'Already tidy — nothing to clear.'}
            </Text>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function BreakdownRow({
  label,
  caption,
  value,
  lineColor,
  ink,
  muted,
  faint,
}: {
  label: string;
  caption: string;
  value: string;
  lineColor: string;
  ink: string;
  muted: string;
  faint: string;
}) {
  return (
    <View style={[styles.row, { borderColor: lineColor }]}>
      <View style={{ flex: 1, paddingRight: space[4] }}>
        <Text style={{ color: ink, fontFamily: fonts.uiMedium, fontSize: 15 }}>{label}</Text>
        <Text style={{ color: faint, fontFamily: fonts.ui, fontSize: 12, marginTop: 2 }}>
          {caption}
        </Text>
      </View>
      <Text style={{ color: muted, fontFamily: fonts.mono, fontSize: 14 }}>{value}</Text>
    </View>
  );
}

function SkeletonRow({ color }: { color: string }) {
  return (
    <View style={[styles.row, { borderColor: 'transparent' }]}>
      <View style={{ flex: 1, paddingRight: space[4] }}>
        <View style={[styles.skelBar, { backgroundColor: color, width: '45%' }]} />
        <View style={[styles.skelBar, { backgroundColor: color, width: '72%', marginTop: 8, height: 10 }]} />
      </View>
      <View style={[styles.skelBar, { backgroundColor: color, width: 52 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, paddingTop: space[3] },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space[5],
    paddingBottom: space[3],
  },
  title: { ...type.screenTitle },
  intro: {
    ...type.uiBody,
    paddingHorizontal: space[5],
    marginBottom: space[4],
  },
  list: {
    paddingHorizontal: space[5],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: space[4],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  totalRow: {
    borderBottomWidth: 0,
    marginTop: space[1],
  },
  actionBlock: {
    paddingHorizontal: space[5],
    marginTop: space[6],
  },
  action: {
    paddingVertical: space[2],
  },
  skelBar: {
    height: 14,
    borderRadius: 4,
  },
});
