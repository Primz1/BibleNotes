import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenHeader } from '@/src/components/ScreenHeader';
import { RowText, Section, ValueRow, divider, rowStyles } from '@/src/components/SettingsRows';
import {
  computeStorageBreakdown,
  formatBytes,
  runManualClearCache,
  type StorageBreakdown,
} from '@/src/lib/storage/cleanup';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space } from '@/src/theme/tokens';

type ClearState =
  | { phase: 'idle' }
  | { phase: 'clearing' }
  | { phase: 'done'; freedBytes: number };

export default function StorageScreen() {
  const { colors } = useTheme();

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
  const clearing = clear.phase === 'clearing';

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]} edges={['top', 'bottom']}>
      <ScreenHeader title="Storage" />

      <ScrollView contentContainerStyle={styles.scroll}>
        <Section label="On this device" first>
          {loading ? (
            <>
              <SkeletonRow color={colors.surfaceSunken} line={colors.line} />
              <SkeletonRow color={colors.surfaceSunken} line={colors.line} />
              <SkeletonRow color={colors.surfaceSunken} line={colors.line} last />
            </>
          ) : (
            <>
              <ValueRow title="Recordings" value={formatBytes(breakdown.recordingsBytes)} />
              <ValueRow title="Bible & study data" value={formatBytes(breakdown.studyBibleBytes)} />
              <ValueRow title="Cache" value={formatBytes(breakdown.cacheBytes)} />
              <ValueRow title="Total" value={formatBytes(breakdown.totalBytes)} emphasis last />
            </>
          )}
        </Section>

        <Section label="Cache">
          <Pressable
            onPress={() => void onClearCache()}
            disabled={loading || clearing}
            accessibilityRole="button"
            accessibilityState={{ disabled: loading || clearing }}
            style={({ pressed }) => [
              rowStyles.row,
              { opacity: loading ? 0.45 : pressed ? 0.55 : 1 },
            ]}>
            <RowText
              title={clearing ? 'Clearing…' : 'Clear cache'}
              detail="Notes, recordings and Bible data are kept"
            />
            {clear.phase === 'done' ? (
              <Text style={[rowStyles.value, { color: colors.inkMuted, fontFamily: fonts.ui }]}>
                {clear.freedBytes > 0 ? `Freed ${formatBytes(clear.freedBytes)}` : 'Nothing to clear'}
              </Text>
            ) : null}
          </Pressable>
        </Section>
      </ScrollView>
    </SafeAreaView>
  );
}

function SkeletonRow({ color, line, last = false }: { color: string; line: string; last?: boolean }) {
  return (
    <View style={[rowStyles.row, divider(line, last)]}>
      <View style={[styles.skelBar, { backgroundColor: color, width: '40%' }]} />
      <View style={rowStyles.flex} />
      <View style={[styles.skelBar, { backgroundColor: color, width: 56 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, paddingTop: space[1] },
  scroll: { paddingBottom: space[8] },
  skelBar: {
    height: 14,
    borderRadius: 4,
  },
});
