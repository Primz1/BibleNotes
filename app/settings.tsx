import { useState, type ReactNode } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as Sentry from '@sentry/react-native';
import { Check } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { clearInterlinearDb } from '@/src/database/interlinear';
import {
  deleteInterlinearDbFile,
  downloadInterlinearDb,
  interlinearDbSizeLabel,
  isInterlinearDbDownloaded,
  type InterlinearDownloadProgress,
} from '@/src/database/interlinear/download';
import { useBibleStore } from '@/src/features/bible/store';
import {
  getTranslation,
  supportsRedLetter,
} from '@/src/features/bible/translations';
import { useReaderPrefsStore } from '@/src/features/bible/readerPrefs';
import { useSettingsStore } from '@/src/features/settings/store';
import {
  WHISPER_MODELS,
  type WhisperModelId,
} from '@/src/features/transcription/whisperModels';
import {
  deleteWhisperModel,
  ensureWhisperModel,
  isModelDownloaded,
  whisperModelSizeLabel,
} from '@/src/features/transcription/whisper';
import type { ThemePreference } from '@/src/types/models';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space } from '@/src/theme/tokens';
import { userFacingError } from '@/src/utils/userFacingError';

const THEME_OPTIONS: { id: ThemePreference; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'auto', label: 'Auto' },
];

/**
 * A heading and the space around it. No box, no surface — the page owns the
 * only background, and sections are separated by air.
 */
function Section({ label, children }: { label: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionLabel, { color: colors.inkMuted, fontFamily: fonts.uiMedium }]}>
        {label}
      </Text>
      {children}
    </View>
  );
}

/**
 * One selectable row.
 *
 * Active state is the title in `accent` plus a trailing checkmark — never a
 * fill, tint or border box. Rows are divided by a single hairline, which is
 * the only thing drawn.
 */
function Row({
  title,
  description,
  active = false,
  disabled = false,
  last = false,
  onPress,
}: {
  title: string;
  description?: string;
  active?: boolean;
  disabled?: boolean;
  last?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ selected: active, disabled }}
      style={({ pressed }) => [
        styles.row,
        {
          borderBottomColor: colors.line,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
          opacity: disabled ? 0.45 : pressed ? 0.55 : 1,
        },
      ]}>
      <View style={styles.rowBody}>
        <Text
          style={{
            color: active ? colors.accent : colors.ink,
            fontFamily: fonts.uiMedium,
            fontSize: 15,
          }}>
          {title}
        </Text>
        {description ? (
          <Text
            style={{
              color: colors.inkFaint,
              fontFamily: fonts.ui,
              fontSize: 12,
              lineHeight: 17,
            }}>
            {description}
          </Text>
        ) : null}
      </View>
      {active ? <Check size={18} color={colors.accent} strokeWidth={2.2} /> : null}
    </Pressable>
  );
}

/**
 * A selectable row that also carries its own storage action.
 *
 * Downloadable things — Strong's interlinear, Whisper models — used to render
 * as two full-width rows each: the model, then "Download Tiny (EN)" beneath it
 * restating the name. Six models filled the screen with twelve rows and the
 * eye had to pair them up. One row, with the action in the trailing slot, says
 * the same thing in half the space.
 *
 * The trailing slot holds one thing at a time, chosen by state: a checkmark
 * when this is the selected model, otherwise the action that applies. The
 * selected model shows no Remove — deleting the thing currently in use is not
 * an action worth offering.
 */
function ManagedRow({
  title,
  meta,
  active = false,
  action,
  onAction,
  last = false,
  onPress,
}: {
  title: string;
  meta?: string;
  active?: boolean;
  action?: 'download' | 'remove' | null;
  onAction?: () => void;
  last?: boolean;
  onPress?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.row,
        {
          borderBottomColor: colors.line,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
        },
      ]}>
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        accessibilityRole="radio"
        accessibilityState={{ selected: active }}
        style={({ pressed }) => [styles.rowBody, { opacity: pressed ? 0.55 : 1 }]}>
        <Text
          style={{
            color: active ? colors.accent : colors.ink,
            fontFamily: fonts.uiMedium,
            fontSize: 15,
          }}>
          {title}
        </Text>
        {meta ? (
          <Text
            style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 12, lineHeight: 17 }}>
            {meta}
          </Text>
        ) : null}
      </Pressable>

      {active ? (
        <Check size={18} color={colors.accent} strokeWidth={2.2} />
      ) : action ? (
        <Pressable
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={`${action === 'download' ? 'Download' : 'Remove'} ${title}`}
          hitSlop={10}
          style={({ pressed }) => ({ opacity: pressed ? 0.55 : 1, paddingLeft: space[3] })}>
          <Text
            style={{
              // Remove is muted rather than accent: it is the destructive one,
              // and accent here would shout louder than the thing it acts on.
              color: action === 'download' ? colors.accent : colors.inkMuted,
              fontFamily: fonts.uiMedium,
              fontSize: 13,
            }}>
            {action === 'download' ? 'Download' : 'Remove'}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A plain text action — download, remove, a legal link. */
function TextAction({
  label,
  onPress,
  last = false,
}: {
  label: string;
  onPress: () => void;
  last?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.row,
        {
          borderBottomColor: colors.line,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
          opacity: pressed ? 0.55 : 1,
        },
      ]}>
      <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium, fontSize: 15 }}>
        {label}
      </Text>
    </Pressable>
  );
}

export default function SettingsScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const preference = useSettingsStore((s) => s.themePreference);
  const setThemePreference = useSettingsStore((s) => s.setThemePreference);
  const whisperModel = useSettingsStore((s) => s.whisperModel);
  const liveVerseDetection = useSettingsStore((s) => s.liveVerseDetection);
  const setLiveVerseDetection = useSettingsStore((s) => s.setLiveVerseDetection);
  const liveWhisperModel = useSettingsStore((s) => s.liveWhisperModel);
  const setLiveWhisperModel = useSettingsStore((s) => s.setLiveWhisperModel);
  const setWhisperModel = useSettingsStore((s) => s.setWhisperModel);
  const translation = useBibleStore((s) => s.translation);
  const redLetterEnabled = useReaderPrefsStore((s) => s.redLetterEnabled);
  const setRedLetterEnabled = useReaderPrefsStore((s) => s.setRedLetterEnabled);
  // A hidden capability rather than a dead switch: ASV has no source data.
  const redLetterAvailable = supportsRedLetter(translation);

  const [interlinearDownloaded, setInterlinearDownloaded] = useState(() =>
    isInterlinearDbDownloaded()
  );
  const [interlinearProgress, setInterlinearProgress] =
    useState<InterlinearDownloadProgress | null>(null);

  /** Size label per downloaded model; absent means not on disk. */
  const [modelState, setModelState] = useState<Partial<Record<WhisperModelId, string>>>(() => {
    const out: Partial<Record<WhisperModelId, string>> = {};
    for (const m of WHISPER_MODELS) {
      if (isModelDownloaded(m.id)) out[m.id] = whisperModelSizeLabel(m.id);
    }
    return out;
  });
  const [modelBusy, setModelBusy] = useState<WhisperModelId | null>(null);
  const [modelProgress, setModelProgress] = useState('Downloading…');

  const refreshModelState = () => {
    const out: Partial<Record<WhisperModelId, string>> = {};
    for (const m of WHISPER_MODELS) {
      if (isModelDownloaded(m.id)) out[m.id] = whisperModelSizeLabel(m.id);
    }
    setModelState(out);
  };

  const downloadModel = async (id: WhisperModelId) => {
    setModelBusy(id);
    setModelProgress('Downloading…');
    try {
      await ensureWhisperModel(id, (p) => {
        setModelProgress(
          p.phase === 'downloading' && p.progress > 0
            ? `Downloading… ${p.progress}%`
            : (p.message ?? 'Downloading…')
        );
      });
      refreshModelState();
    } catch (e) {
      if (__DEV__) console.error(e);
      Alert.alert(
        'Speech model',
        userFacingError(e, 'Couldn’t download that model. Check your connection and try again.')
      );
    } finally {
      setModelBusy(null);
    }
  };

  const removeModel = (id: WhisperModelId) => {
    Alert.alert('Remove this model?', 'You can download it again any time.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          deleteWhisperModel(id);
          refreshModelState();
        },
      },
    ]);
  };

  const downloadInterlinear = async () => {
    setInterlinearProgress({ phase: 'downloading', progress: 0 });
    try {
      await downloadInterlinearDb((p) => setInterlinearProgress(p));
      setInterlinearDownloaded(true);
    } catch (e) {
      if (__DEV__) console.error(e);
      Alert.alert(
        'Interlinear data',
        userFacingError(
          e,
          'Couldn’t download interlinear data. Check your connection and try again.'
        )
      );
    } finally {
      setInterlinearProgress(null);
    }
  };

  const removeInterlinear = () => {
    Alert.alert('Remove interlinear data?', 'You can download it again any time.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          deleteInterlinearDbFile();
          clearInterlinearDb();
          setInterlinearDownloaded(false);
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.ink, fontFamily: fonts.uiSemiBold }]}>
          Settings
        </Text>
        <Pressable onPress={() => router.back()} hitSlop={8} accessibilityRole="button">
          <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>Done</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: space[8] }}>
        <Section label="Appearance">
          <View style={[styles.seg, { borderColor: colors.line }]}>
            {THEME_OPTIONS.map((opt) => {
              const active = preference === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => setThemePreference(opt.id)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  style={[styles.segOpt, active && { backgroundColor: colors.surface }]}>
                  <Text
                    style={{
                      color: active ? colors.ink : colors.inkMuted,
                      fontFamily: fonts.uiMedium,
                      fontSize: 13,
                    }}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Section>

        <Section label="Reading">
          <Row
            title="Red letter"
            description={
              redLetterAvailable
                ? 'Show the words of Christ in red.'
                : `${getTranslation(translation).shortName} has no words-of-Christ data.`
            }
            active={redLetterEnabled && redLetterAvailable}
            disabled={!redLetterAvailable}
            last
            onPress={() => setRedLetterEnabled(!redLetterEnabled)}
          />
        </Section>

        <Section label="Study data">
          {interlinearProgress ? (
            <View style={styles.row}>
              <View style={styles.rowBody}>
                <View style={[styles.progressTrack, { backgroundColor: colors.line }]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        backgroundColor: colors.accent,
                        width: `${Math.max(4, interlinearProgress.progress)}%`,
                      },
                    ]}
                  />
                </View>
                <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, fontSize: 12 }}>
                  Downloading… {interlinearProgress.progress}%
                </Text>
              </View>
            </View>
          ) : (
            <ManagedRow
              title="Interlinear"
              meta={
                interlinearDownloaded
                  ? `Hebrew and Greek per word · ${interlinearDbSizeLabel()}`
                  : 'Hebrew and Greek per word · optional download'
              }
              action={interlinearDownloaded ? 'remove' : 'download'}
              onAction={
                interlinearDownloaded ? removeInterlinear : () => void downloadInterlinear()
              }
              last
            />
          )}
        </Section>

        <Section label="Storage">
          <TextAction label="Manage storage" onPress={() => router.push('/storage')} last />
        </Section>

        <Section label="Transcription">
          {WHISPER_MODELS.map((m, i) => {
            const downloaded = !!modelState[m.id];
            const busy = modelBusy === m.id;
            const selected = whisperModel === m.id;
            // m.blurb already leads with the approximate size, so appending the
            // on-disk size printed two of them: "~142 MB · balanced … · 141 MB".
            // Downloaded means the real figure is known, so it replaces the
            // estimate rather than joining it.
            const meta = busy
              ? modelProgress
              : downloaded
                ? `${modelState[m.id]} · ${m.blurb.replace(/^~?[\d.]+\s*MB\s*·\s*/i, '')}`
                : m.blurb;
            return (
              <ManagedRow
                key={m.id}
                title={m.label}
                meta={meta}
                active={selected}
                action={busy ? null : downloaded ? 'remove' : 'download'}
                onAction={busy ? undefined : downloaded ? () => removeModel(m.id) : () => void downloadModel(m.id)}
                onPress={downloaded ? () => setWhisperModel(m.id) : undefined}
                last={i === WHISPER_MODELS.length - 1}
              />
            );
          })}
        </Section>

        <Section label="Live Scripture Detection">
          <Row
            title="Detect verses while recording (Beta)"
            description="Find spoken references during the sermon instead of after it. Uses more battery."
            active={liveVerseDetection}
            onPress={() => setLiveVerseDetection(!liveVerseDetection)}
            last={!liveVerseDetection}
          />
          {liveVerseDetection
            ? WHISPER_MODELS.map((m, i) => {
                const downloaded = !!modelState[m.id];
                const busy = modelBusy === m.id;
                const selected = liveWhisperModel === m.id;
                const meta = busy
                  ? modelProgress
                  : downloaded
                    ? `${modelState[m.id]} · live while recording`
                    : `${m.blurb} · download to use live`;
                return (
                  <ManagedRow
                    key={`live-${m.id}`}
                    title={`Live: ${m.label}`}
                    meta={meta}
                    active={selected}
                    action={busy ? null : downloaded ? 'remove' : 'download'}
                    onAction={
                      busy
                        ? undefined
                        : downloaded
                          ? () => removeModel(m.id)
                          : () => void downloadModel(m.id)
                    }
                    onPress={downloaded ? () => setLiveWhisperModel(m.id) : undefined}
                    last={i === WHISPER_MODELS.length - 1}
                  />
                );
              })
            : null}
        </Section>

        <Section label="About">
          {(
            [
              { label: 'Privacy Policy', href: '/legal/privacy' },
              { label: 'Terms of Use', href: '/legal/terms' },
              { label: 'Credits & Attribution', href: '/legal/credits' },
              { label: 'Open Source Licenses', href: '/legal/licenses' },
            ] as const
          ).map((row, i, all) => (
            <TextAction
              key={row.href}
              label={row.label}
              onPress={() => router.push(row.href)}
              last={i === all.length - 1}
            />
          ))}
        </Section>

        {__DEV__ ? (
          <Section label="Developer">
            <TextAction
              label="Break the world (Sentry test)"
              last
              onPress={() => {
                Sentry.logger.info('User triggered test error', {
                  action: 'test_error_button_click',
                });
                Sentry.metrics.count('test_counter', 1);
                throw new Error('This is your first error!');
              }}
            />
          </Section>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, paddingTop: space[3] },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space[5],
    paddingBottom: space[4],
  },
  title: { fontSize: 24, letterSpacing: -0.3 },
  /** Generous air above each heading is what separates sections. */
  section: { paddingHorizontal: space[5], marginBottom: space[8] },
  sectionLabel: {
    fontSize: 11,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginBottom: space[3],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingVertical: 15,
  },
  rowBody: { flex: 1, gap: 3 },
  /** One control with a subtle track, not three separate boxes. */
  seg: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 3,
    gap: 2,
  },
  segOpt: {
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  progressTrack: { height: 2, borderRadius: 1, overflow: 'hidden' },
  progressFill: { height: 2 },
});
