import {
  Literata_400Regular,
  Literata_400Regular_Italic,
  Literata_500Medium,
} from '@expo-google-fonts/literata';
import {
  HankenGrotesk_400Regular,
  HankenGrotesk_500Medium,
  HankenGrotesk_600SemiBold,
} from '@expo-google-fonts/hanken-grotesk';
import { IBMPlexMono_400Regular } from '@expo-google-fonts/ibm-plex-mono';
import { isRunningInExpoGo } from 'expo';
import { useFonts } from 'expo-font';
import { Stack, useNavigationContainerRef } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import * as Sentry from '@sentry/react-native';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Buffer } from 'buffer';
import { Pressable, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppErrorBoundary } from '@/src/components/AppErrorBoundary';
import { BackgroundHousekeeping } from '@/src/components/BackgroundHousekeeping';
import { initDatabase } from '@/src/database';
import { setBibleDb } from '@/src/database/bible';
import { setInterlinearDb } from '@/src/database/interlinear';
import {
  isInterlinearDbDownloaded,
  openInterlinearDbFile,
} from '@/src/database/interlinear/download';
import { LexiconSheet } from '@/src/features/lexicon/LexiconSheet';
import { RecorderHost } from '@/src/features/transcription/RecorderHost';
import { VersePreviewSheet } from '@/src/features/references/VersePreviewSheet';
import { hydrateNoteUi } from '@/src/features/notes/noteUiStore';
import { hydrateReaderPrefs } from '@/src/features/bible/readerPrefs';
import {
  BIBLE_DB_FILENAME,
  deleteSupersededBibleDbs,
} from '@/src/database/bible/version';
import { deleteSupersededStudyDbs } from '@/src/database/study/schema';
import {
  hydrateLiveDetection,
  hydrateTheme,
  hydrateWhisperModel,
  useSettingsStore,
} from '@/src/features/settings/store';
import { AppThemeProvider, useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space } from '@/src/theme/tokens';
import { userFacingError } from '@/src/utils/userFacingError';

const navigationIntegration = Sentry.reactNavigationIntegration({
  enableTimeToInitialDisplay: !isRunningInExpoGo(),
});

Sentry.init({
  dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
  environment: __DEV__ ? 'development' : 'production',
  sendDefaultPii: true,
  enableLogs: true,
  tracesSampleRate: __DEV__ ? 1.0 : 0.2,
  replaysSessionSampleRate: __DEV__ ? 1.0 : 0.1,
  replaysOnErrorSampleRate: 1.0,
  integrations: [navigationIntegration, Sentry.mobileReplayIntegration()],
  enableNativeFramesTracking: !isRunningInExpoGo(),
});

// whisper.rn → safe-buffer expects Node's Buffer
(globalThis as typeof globalThis & { Buffer: typeof Buffer }).Buffer =
  (globalThis as typeof globalThis & { Buffer?: typeof Buffer }).Buffer || Buffer;

export { AppErrorBoundary as ErrorBoundary };

export const unstable_settings = {
  initialRouteName: '(tabs)',
};

SplashScreen.preventAutoHideAsync();

function BibleDbBridge({
  children,
  onReady,
}: {
  children: ReactNode;
  onReady: () => void;
}) {
  const db = useSQLiteContext();
  useEffect(() => {
    setBibleDb(db);
    onReady();
  }, [db, onReady]);
  return <>{children}</>;
}

function RootLayout() {
  const ref = useNavigationContainerRef();
  const [appDbReady, setAppDbReady] = useState(false);
  const [bibleDbReady, setBibleDbReady] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const themeHydrated = useSettingsStore((s) => s.themeHydrated);

  const markBibleDbReady = useCallback(() => setBibleDbReady(true), []);

  const [fontsLoaded, fontError] = useFonts({
    Literata_400Regular,
    Literata_400Regular_Italic,
    Literata_500Medium,
    HankenGrotesk_400Regular,
    HankenGrotesk_500Medium,
    HankenGrotesk_600SemiBold,
    IBMPlexMono_400Regular,
  });

  useEffect(() => {
    if (ref) {
      navigationIntegration.registerNavigationContainer(ref);
    }
  }, [ref]);

  useEffect(() => {
    if (fontError) throw fontError;
  }, [fontError]);

  // Hydrate theme ASAP so light/dark sticks across restarts (before first paint).
  // Call the module export — not a store selector — so this never hits
  // "undefined is not a function" if a stale zustand singleton lacks the action.
  useEffect(() => {
    void hydrateTheme();
    void hydrateNoteUi();
    void hydrateReaderPrefs();
    // These two were persisted but never read back: `hydrateWhisperModel` was
    // imported here and not called, so a chosen Whisper model reset to base.en
    // on every launch — the exact failure its own comment describes.
    void hydrateWhisperModel();
    void hydrateLiveDetection();
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await initDatabase();
        if (!cancelled) setAppDbReady(true);
      } catch (e) {
        if (!cancelled) {
          setDbError(e instanceof Error ? e.message : 'Database failed to open');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Interlinear is an optional download (see src/database/interlinear/download.ts);
  // only open it here if a previous session already fetched it. Non-blocking —
  // never gates the splash screen or app startup.
  useEffect(() => {
    if (!appDbReady) return;
    void deleteSupersededBibleDbs();
    void deleteSupersededStudyDbs();
    if (!isInterlinearDbDownloaded()) return;
    let cancelled = false;
    openInterlinearDbFile()
      .then((db) => {
        if (!cancelled) setInterlinearDb(db);
      })
      .catch((e) => {
        if (__DEV__) console.error('[Interlinear]', e);
      });
    return () => {
      cancelled = true;
    };
  }, [appDbReady]);

  // The bundled Bible database is ~87 MB and is copied out of assets on first
  // launch; keep the splash up until then or we flash a blank screen while
  // SQLiteProvider renders null.
  useEffect(() => {
    if (fontsLoaded && themeHydrated && (dbError || (appDbReady && bibleDbReady))) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, themeHydrated, appDbReady, bibleDbReady, dbError]);

  if (!fontsLoaded || !themeHydrated) return null;

  if (dbError) {
    if (__DEV__) console.error('[Database]', dbError);
    return (
      <DatabaseErrorScreen
        message={userFacingError(dbError, 'Try force-closing the app and opening it again.')}
        onRetry={() => {
          setDbError(null);
          setAppDbReady(false);
          void initDatabase()
            .then(() => setAppDbReady(true))
            .catch((e) =>
              setDbError(e instanceof Error ? e.message : 'Database failed to open')
            );
        }}
      />
    );
  }

  if (!appDbReady) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SQLiteProvider
        databaseName={BIBLE_DB_FILENAME}
        assetSource={{ assetId: require('../assets/bible/bible.db') }}>
        <BibleDbBridge onReady={markBibleDbReady}>
          <AppThemeProvider>
            <RootNav />
            <LexiconSheet />
            {/* Light passage view for a tapped reference — one indexed read,
                no chapter reader, no split-pane resize. */}
            <VersePreviewSheet />
            {/* One microphone for the process. Mounted here rather than in
                note/[id] so navigating back to a note can't spawn a second
                host that hijacks the live capture's controls. */}
            <RecorderHost />
            <BackgroundHousekeeping />
          </AppThemeProvider>
        </BibleDbBridge>
      </SQLiteProvider>
    </GestureHandlerRootView>
  );
}

export default Sentry.wrap(RootLayout);

function DatabaseErrorScreen({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  const insets = useSafeAreaInsets();

  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 24,
        paddingTop: insets.top + space[3],
        paddingBottom: insets.bottom + space[3],
      }}>
      <Text style={{ fontFamily: fonts.uiSemiBold, fontSize: 17, textAlign: 'center' }}>
        Couldn&apos;t open local notes storage
      </Text>
      <Text style={{ marginTop: 8, textAlign: 'center', opacity: 0.7, fontFamily: fonts.ui }}>
        {message}
      </Text>
      <Pressable onPress={onRetry} style={{ marginTop: 20, paddingHorizontal: 16, paddingVertical: 10 }}>
        <Text style={{ fontFamily: fonts.uiMedium, color: '#9B2C2C' }}>Try again</Text>
      </Pressable>
    </View>
  );
}

function RootNav() {
  const { colors, isDark } = useTheme();

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
          animation: 'slide_from_right',
        }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="note/[id]" />
        <Stack.Screen name="scripture-index" />
        <Stack.Screen
          name="settings"
          options={{ presentation: 'modal', headerShown: false }}
        />
        <Stack.Screen
          name="storage"
          options={{ presentation: 'modal', headerShown: false }}
        />
        <Stack.Screen name="legal/privacy" />
        <Stack.Screen name="legal/terms" />
        <Stack.Screen name="legal/credits" />
        <Stack.Screen name="legal/licenses" />
      </Stack>
    </>
  );
}
