/**
 * No-op stand-in for @sentry/react-native, used only by the Expo Go bundle.
 *
 * Expo Go ships a fixed native binary containing the Expo SDK and nothing else,
 * so `@sentry/react-native` cannot load there — importing it crashes the app on
 * startup. Rather than guard 26 call sites, metro.config.js swaps the whole
 * module for this one when EXPO_GO is set.
 *
 * The surface here is exactly what the app calls, nothing more. If a new Sentry
 * API is used and not added here, the Expo Go bundle fails with a clear
 * "not a function" at the call site rather than anything mysterious.
 *
 * Crash reporting is therefore absent in Expo Go. That is the trade for running
 * without a native build, and it is why Expo Go is a preview surface only —
 * never something to judge stability from.
 */

type AnyFn = (...args: unknown[]) => unknown;

const noop = (): void => {};
const passthrough = <T>(value: T): T => value;

export function init(_options?: unknown): void {}

export function captureException(error: unknown, _hint?: unknown): string {
  // Keep the signal in the one place that still exists in Expo Go: the console.
  if (__DEV__) console.warn('[sentry stub] captureException', error);
  return '';
}

export function captureMessage(message: string): string {
  if (__DEV__) console.warn('[sentry stub] captureMessage', message);
  return '';
}

/** Sentry.wrap wraps the root component; here it must return it untouched. */
export const wrap = passthrough as <T>(component: T) => T;

export const reactNavigationIntegration = (_options?: unknown) => ({
  name: 'ReactNavigationStub',
  registerNavigationContainer: noop,
});

export const mobileReplayIntegration = (_options?: unknown) => ({
  name: 'MobileReplayStub',
});

export const metrics = {
  increment: noop as AnyFn,
  distribution: noop as AnyFn,
  gauge: noop as AnyFn,
  set: noop as AnyFn,
};

export const logger = {
  trace: noop as AnyFn,
  debug: noop as AnyFn,
  info: noop as AnyFn,
  warn: noop as AnyFn,
  error: noop as AnyFn,
  fatal: noop as AnyFn,
};

export const setUser = noop;
export const setTag = noop;
export const setContext = noop;
export const addBreadcrumb = noop;
export const withScope = (callback: (scope: unknown) => void) => callback({});
export const flush = async (): Promise<boolean> => true;
export const close = async (): Promise<void> => {};
