import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ErrorBoundaryProps } from 'expo-router';
import * as Sentry from '@sentry/react-native';
import { useEffect } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fonts, space } from '@/src/theme/tokens';
import { userFacingError } from '@/src/utils/userFacingError';

/**
 * Friendly route error UI — no stack traces on device.
 * Logs the real error for developers.
 */
export function AppErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const insets = useSafeAreaInsets();

  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  if (__DEV__) {
    console.error('[AppErrorBoundary]', error);
  }

  const message = userFacingError(error, 'This screen couldn’t load. You can try again.');

  return (
    <View style={[styles.wrap, { paddingTop: insets.top + space[3], paddingBottom: insets.bottom + space[3] }]}>
      <Text style={styles.title}>Something went wrong</Text>
      <Text style={styles.body}>{message}</Text>
      <Pressable onPress={retry} style={styles.btn} accessibilityRole="button">
        <Text style={styles.btnText}>Try again</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space[6],
    backgroundColor: '#F9F7F3',
  },
  title: {
    fontFamily: fonts.uiSemiBold,
    fontSize: 18,
    color: '#1A1613',
    textAlign: 'center',
  },
  body: {
    fontFamily: fonts.ui,
    fontSize: 15,
    lineHeight: 22,
    color: '#6B6259',
    textAlign: 'center',
    marginTop: space[3],
  },
  btn: {
    marginTop: space[5],
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#1A1613',
  },
  btnText: {
    fontFamily: fonts.uiMedium,
    fontSize: 15,
    color: '#F9F7F3',
  },
});
