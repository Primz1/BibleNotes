import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import * as Sentry from '@sentry/react-native';
import { Check } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenHeader } from '@/src/components/ScreenHeader';
import { SegmentedControl } from '@/src/components/SegmentedControl';
import {
  NavRow,
  RowText,
  Section,
  ToggleRow,
  divider,
  rowStyles,
} from '@/src/components/SettingsRows';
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
import { fonts, space } from '@/src/theme/tokens';
import { userFacingError } from '@/src/utils/userFacingError';

const THEME_OPTIONS: { id: ThemePreference; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'auto', label: 'Auto' },
];

const LEGAL_LINKS = [
  { label: 'Privacy Policy', href: '/legal/privacy' },
  { label: 'Terms of Use', href: '/legal/terms' },
  { label: 'Credits & Attribution', href: '/legal/credits' },
  { label: 'Open Source Licenses', href: '/legal/licenses' },
] as const;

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
 *
 * Active state is the title in `accent` plus the checkmark — never a fill,
 * tint or border box.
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
    <View style={[rowStyles.row, divider(colors.line, last)]}>
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        accessibilityRole="radio"
        accessibilityState={{ selected: active }}
        style={({ pressed }) => [rowStyles.body, { opacity: pressed ? 0.55 : 1 }]}>
        <RowText title={title} detail={meta} titleColor={active ? colors.accent : undefined} />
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
              // Download is the constructive action, so it gets the weight;
              // Remove stays quiet so it never out-shouts the thing it removes.
              color: action === 'download' ? colors.ink : colors.inkMuted,
              fontFamily: action === 'download' ? fonts.uiSemiBold : fonts.uiMedium,
              fontSize: 14,
            }}>
            {action === 'download' ? 'Download' : 'Remove'}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export default function SettingsScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const preference = useSettingsStore((s) => s.themePreference);
  const setThemePreference = useSettingsStore((s) => s.setThemePreference);
  const whisperModel = useSettingsStore((s) => s.whisperModel);
  const setWhisperModel = useSettingsStore((s) => s.setWhisperModel);
  const translation = useBibleStore((s) => s.translation);
  const redLetterEnabled = useReaderPrefsStore((s) => s.redLetterEnabled);
  const setRedLetterEnabled = useReaderPrefsStore((s) => s.setRedLetterEnabled);
  // A hidden capability rather than a dead switch: ASV has no source data.
  const redLetterAvailable = supportsRedLetter(translation);
  const version = Constants.expoConfig?.version;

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
      <ScreenHeader title="Settings" />

      <ScrollView contentContainerStyle={styles.scroll}>
        <Section label="Display" first>
          <SegmentedControl
            options={THEME_OPTIONS}
            value={preference}
            onChange={setThemePreference}
            style={styles.theme}
          />
          <ToggleRow
            title="Words of Christ in red"
            detail={
              redLetterAvailable
                ? undefined
                : `Not available in ${getTranslation(translation).shortName}`
            }
            value={redLetterEnabled && redLetterAvailable}
            disabled={!redLetterAvailable}
            onValueChange={setRedLetterEnabled}
            last
          />
        </Section>

        <Section label="Data & storage">
          {interlinearProgress ? (
            <View style={[rowStyles.row, divider(colors.line, false)]}>
              <View style={rowStyles.body}>
                <Text style={[rowStyles.title, { color: colors.ink, fontFamily: fonts.uiMedium }]}>
                  Interlinear
                </Text>
                <View style={[styles.progressTrack, { backgroundColor: colors.line }]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        backgroundColor: colors.ink,
                        width: `${Math.max(4, interlinearProgress.progress)}%`,
                      },
                    ]}
                  />
                </View>
              </View>
              <Text style={[rowStyles.value, { color: colors.inkMuted, fontFamily: fonts.ui }]}>
                {interlinearProgress.progress}%
              </Text>
            </View>
          ) : (
            <ManagedRow
              title="Interlinear"
              meta={
                interlinearDownloaded
                  ? `Hebrew and Greek per word · ${interlinearDbSizeLabel()}`
                  : 'Hebrew and Greek per word'
              }
              action={interlinearDownloaded ? 'remove' : 'download'}
              onAction={
                interlinearDownloaded ? removeInterlinear : () => void downloadInterlinear()
              }
            />
          )}
          <NavRow title="Storage" onPress={() => router.push('/storage')} last />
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

        <Section label="About">
          {LEGAL_LINKS.map((link, i) => (
            <NavRow
              key={link.href}
              title={link.label}
              onPress={() => router.push(link.href)}
              last={i === LEGAL_LINKS.length - 1}
            />
          ))}
        </Section>

        {__DEV__ ? (
          <Section label="Developer">
            <NavRow
              title="Break the world (Sentry test)"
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

        {version ? (
          <Text style={[styles.version, { color: colors.inkFaint, fontFamily: fonts.ui }]}>
            Church Notes {version}
          </Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, paddingTop: space[1] },
  scroll: { paddingBottom: space[8] },
  theme: {
    marginTop: space[2],
    marginBottom: space[2],
  },
  progressTrack: { height: 2, borderRadius: 1, overflow: 'hidden', marginTop: space[2] },
  progressFill: { height: 2 },
  version: {
    textAlign: 'center',
    fontSize: 12,
    lineHeight: 16,
    marginTop: space[8],
  },
});
