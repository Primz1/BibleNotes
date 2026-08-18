import { useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as Sentry from '@sentry/react-native';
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
import { TRANSLATIONS } from '@/src/features/bible/translations';
import { useSettingsStore } from '@/src/features/settings/store';
import { WHISPER_MODELS } from '@/src/features/transcription/whisperModels';
import { useSyncStore } from '@/src/features/sync/store';
import type { ThemePreference } from '@/src/types/models';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space, type } from '@/src/theme/tokens';
import { userFacingError } from '@/src/utils/userFacingError';

const THEME_OPTIONS: { id: ThemePreference; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'auto', label: 'Auto' },
];

export default function SettingsScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const preference = useSettingsStore((s) => s.themePreference);
  const setThemePreference = useSettingsStore((s) => s.setThemePreference);
  const enrichmentMode = useSettingsStore((s) => s.enrichmentMode);
  const setEnrichmentMode = useSettingsStore((s) => s.setEnrichmentMode);
  const whisperModel = useSettingsStore((s) => s.whisperModel);
  const setWhisperModel = useSettingsStore((s) => s.setWhisperModel);
  const translation = useBibleStore((s) => s.translation);
  const setTranslation = useBibleStore((s) => s.setTranslation);

  const pbUrl = useSyncStore((s) => s.pbUrl);
  const setPbUrl = useSyncStore((s) => s.setPbUrl);
  const email = useSyncStore((s) => s.email);
  const status = useSyncStore((s) => s.status);
  const message = useSyncStore((s) => s.message);
  const signIn = useSyncStore((s) => s.signIn);
  const signUp = useSyncStore((s) => s.signUp);
  const signInAnonymous = useSyncStore((s) => s.signInAnonymous);
  const signOut = useSyncStore((s) => s.signOut);
  const syncNow = useSyncStore((s) => s.syncNow);

  const [authEmail, setAuthEmail] = useState('');
  const [password, setPassword] = useState('');
  const [urlDraft, setUrlDraft] = useState(pbUrl);

  const [interlinearDownloaded, setInterlinearDownloaded] = useState(() =>
    isInterlinearDbDownloaded()
  );
  const [interlinearProgress, setInterlinearProgress] =
    useState<InterlinearDownloadProgress | null>(null);

  const downloadInterlinear = async () => {
    setInterlinearProgress({ phase: 'downloading', progress: 0 });
    try {
      await downloadInterlinearDb((p) => setInterlinearProgress(p));
      setInterlinearDownloaded(true);
    } catch (e) {
      if (__DEV__) console.error(e);
      Alert.alert(
        'Interlinear data',
        userFacingError(e, 'Couldn’t download interlinear data. Check your connection and try again.')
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
        <Pressable onPress={() => router.back()}>
          <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>Done</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: space[8] }}>
      <View style={styles.section}>
        <Text style={[styles.sectionLabel, { color: colors.inkMuted, fontFamily: fonts.uiMedium }]}>
          Appearance
        </Text>
        <View
          style={[
            styles.seg,
            { backgroundColor: colors.surfaceSunken, borderColor: colors.line },
          ]}>
          {THEME_OPTIONS.map((opt) => {
            const active = preference === opt.id;
            return (
              <Pressable
                key={opt.id}
                onPress={() => setThemePreference(opt.id)}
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
      </View>

      <View style={styles.section}>
        <Text style={[styles.sectionLabel, { color: colors.inkMuted, fontFamily: fonts.uiMedium }]}>
          Reading
        </Text>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium }}>Default translation</Text>
          <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 12, marginTop: 4 }}>
            Public-domain texts only. Copyrighted editions (CSB, ESV, NIV…) need a publisher license.
          </Text>
          <View style={{ marginTop: 10, gap: 8 }}>
            {TRANSLATIONS.map((t) => {
              const active = translation === t.id;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => setTranslation(t.id)}
                  style={[
                    styles.transRow,
                    {
                      borderColor: active ? colors.accent : colors.line,
                      backgroundColor: active ? colors.accentTint : colors.surfaceSunken,
                    },
                  ]}>
                  <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold }}>
                    {t.shortName}
                  </Text>
                  <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, fontSize: 13 }}>
                    {t.name} · {t.license}
                  </Text>
                  <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 12 }}>
                    {t.blurb}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={[styles.sectionLabel, { color: colors.inkMuted, fontFamily: fonts.uiMedium }]}>
          Study data
        </Text>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium }}>
            Interlinear (Greek/Hebrew)
          </Text>
          <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 12, marginTop: 4 }}>
            Original-language text, glosses, and Strong&apos;s numbers for every verse.
            Optional — about 90 MB, downloaded once, works offline afterward.
          </Text>
          {interlinearProgress ? (
            <View style={{ marginTop: 12 }}>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    { backgroundColor: colors.accent, width: `${Math.max(4, interlinearProgress.progress)}%` },
                  ]}
                />
              </View>
              <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, fontSize: 12, marginTop: 6 }}>
                Downloading… {interlinearProgress.progress}%
              </Text>
            </View>
          ) : interlinearDownloaded ? (
            <>
              <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, fontSize: 12, marginTop: 8 }}>
                Downloaded · {interlinearDbSizeLabel()}
              </Text>
              <Pressable onPress={removeInterlinear} style={{ marginTop: 10 }}>
                <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>Remove</Text>
              </Pressable>
            </>
          ) : (
            <Pressable onPress={() => void downloadInterlinear()} style={{ marginTop: 10 }}>
              <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>Download</Text>
            </Pressable>
          )}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={[styles.sectionLabel, { color: colors.inkMuted, fontFamily: fonts.uiMedium }]}>
          Storage
        </Text>
        <Pressable
          onPress={() => router.push('/storage')}
          style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flex: 1, paddingRight: space[4] }}>
              <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium }}>Manage storage</Text>
              <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 12, marginTop: 4 }}>
                See what’s using space and clear temporary files.
              </Text>
            </View>
            <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, fontSize: 18 }}>›</Text>
          </View>
        </Pressable>
      </View>

      <View style={styles.section}>
        <Text style={[styles.sectionLabel, { color: colors.inkMuted, fontFamily: fonts.uiMedium }]}>
          Sync & account
        </Text>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, marginBottom: 8 }}>
            {message}
          </Text>
          <TextInput
            value={urlDraft}
            onChangeText={setUrlDraft}
            onBlur={() => setPbUrl(urlDraft.trim())}
            placeholder="PocketBase URL (optional)"
            placeholderTextColor={colors.inkFaint}
            autoCapitalize="none"
            style={[styles.input, { color: colors.ink, borderColor: colors.line }]}
          />
          {!email ? (
            <>
              <TextInput
                value={authEmail}
                onChangeText={setAuthEmail}
                placeholder="Email"
                placeholderTextColor={colors.inkFaint}
                autoCapitalize="none"
                style={[styles.input, { color: colors.ink, borderColor: colors.line, marginTop: 8 }]}
              />
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="Password"
                placeholderTextColor={colors.inkFaint}
                secureTextEntry
                style={[styles.input, { color: colors.ink, borderColor: colors.line, marginTop: 8 }]}
              />
              <Pressable
                onPress={() =>
                  void signIn(authEmail, password).catch((e) => {
                    if (__DEV__) console.error(e);
                    Alert.alert('Sign in', userFacingError(e, 'Couldn’t sign in. Check your details and try again.'));
                  })
                }
                style={{ marginTop: 12 }}>
                <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>Sign in</Text>
              </Pressable>
              <Pressable
                onPress={() =>
                  void signUp(authEmail, password).catch((e) => {
                    if (__DEV__) console.error(e);
                    Alert.alert('Sign up', userFacingError(e, 'Couldn’t create the account. Try again.'));
                  })
                }
                style={{ marginTop: 10 }}>
                <Text style={{ color: colors.inkMuted, fontFamily: fonts.uiMedium }}>
                  Create account
                </Text>
              </Pressable>
              <Pressable onPress={() => void signInAnonymous()} style={{ marginTop: 10 }}>
                <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold }}>
                  Continue without an account
                </Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium }}>{email}</Text>
              <Pressable onPress={() => void syncNow()} style={{ marginTop: 12 }}>
                <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>
                  {status === 'syncing' ? 'Syncing…' : 'Sync now'}
                </Text>
              </Pressable>
              <Pressable onPress={signOut} style={{ marginTop: 10 }}>
                <Text style={{ color: colors.inkMuted, fontFamily: fonts.uiMedium }}>Sign out</Text>
              </Pressable>
            </>
          )}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={[styles.sectionLabel, { color: colors.inkMuted, fontFamily: fonts.uiMedium }]}>
          Transcription
        </Text>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium }}>AI enrichment</Text>
          <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 12, marginTop: 4 }}>
            Recording, on-device Whisper, and scripture extraction always work offline. Enrichment
            (summary / outline) is optional and never required. Cloud mode sends transcript text
            only — never the audio.
          </Text>
          <View style={{ marginTop: 10, gap: 8 }}>
            {(
              [
                { id: 'off' as const, label: 'Off', blurb: 'Default — transcript + extraction only' },
                {
                  id: 'on-device' as const,
                  label: 'On device',
                  blurb: 'Phase 5 — small local model (coming soon)',
                },
                {
                  id: 'cloud' as const,
                  label: 'Cloud (my key)',
                  blurb: 'Phase 5 — BYO key; text only',
                },
              ] as const
            ).map((opt) => {
              const active = enrichmentMode === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => setEnrichmentMode(opt.id)}
                  style={[
                    styles.transRow,
                    {
                      borderColor: active ? colors.accent : colors.line,
                      backgroundColor: active ? colors.accentTint : colors.surfaceSunken,
                    },
                  ]}>
                  <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold }}>{opt.label}</Text>
                  <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, fontSize: 13 }}>
                    {opt.blurb}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium, marginTop: 16 }}>
            Whisper model
          </Text>
          <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 12, marginTop: 4 }}>
            Downloaded on first use into app storage. Needs a development / EAS build (not Expo Go).
          </Text>
          <View style={{ marginTop: 10, gap: 8 }}>
            {WHISPER_MODELS.map((m) => {
              const active = whisperModel === m.id;
              return (
                <Pressable
                  key={m.id}
                  onPress={() => setWhisperModel(m.id)}
                  style={[
                    styles.transRow,
                    {
                      borderColor: active ? colors.accent : colors.line,
                      backgroundColor: active ? colors.accentTint : colors.surfaceSunken,
                    },
                  ]}>
                  <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold }}>{m.label}</Text>
                  <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, fontSize: 13 }}>
                    {m.blurb}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={[styles.sectionLabel, { color: colors.inkMuted, fontFamily: fonts.uiMedium }]}>
          About
        </Text>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium }}>Church Notes</Text>
          <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, marginTop: 4 }}>
            Offline-first notes for sermon and study. Bundled texts (WEB, WEBBE, BSB, ASV,
            KJV) are public domain. Strong&apos;s dictionary © Open Scriptures (CC-BY-SA).
          </Text>
        </View>
      </View>

      {__DEV__ ? (
        <View style={styles.section}>
          <Text style={[styles.sectionLabel, { color: colors.inkMuted, fontFamily: fonts.uiMedium }]}>
            Developer
          </Text>
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
            <Pressable
              onPress={() => {
                Sentry.logger.info('User triggered test error', {
                  action: 'test_error_button_click',
                });
                Sentry.metrics.count('test_counter', 1);
                throw new Error('This is your first error!');
              }}>
              <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>
                Break the world (Sentry test)
              </Text>
            </Pressable>
          </View>
        </View>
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
  title: { ...type.screenTitle },
  section: {
    paddingHorizontal: space[5],
    marginBottom: space[5],
  },
  sectionLabel: {
    ...type.label,
    marginBottom: space[2],
  },
  seg: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 2,
  },
  segOpt: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 8,
  },
  card: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space[4],
  },
  transRow: {
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 2,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.input,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: fonts.ui,
    fontSize: 15,
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: 'rgba(120,120,120,0.25)',
  },
  progressFill: { height: 4, borderRadius: 2 },
});
