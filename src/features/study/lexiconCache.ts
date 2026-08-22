import * as Sentry from '@sentry/react-native';

import { getBibleDb } from '@/src/database/bible';
import { listStrongsForBrowse, type StrongsBrowseEntry } from '@/src/database/bible/queries';
import { buildLexiconRows, type LexiconRow } from '@/src/features/study/lexiconBrowse';

/**
 * The Words browse list, built once at launch and held for the session.
 *
 * The Words screen used to build this the first time it was opened, which meant
 * a visible "Loading the lexicon…" line: 14,197 rows crossing the bridge while
 * the reader watched. Warming it during startup — after first paint, alongside
 * the cache sweep — means the screen is simply ready.
 *
 * Held for the session rather than re-queried: `strongs` never changes at
 * runtime, and the rows are narrow. The two arrays together are a few MB, the
 * same order as the topic cache already holds.
 */

export type LexiconIndex = {
  entries: StrongsBrowseEntry[];
  rows: LexiconRow[];
  letterIndex: Map<string, number>;
};

const EMPTY: LexiconIndex = { entries: [], rows: [], letterIndex: new Map() };

let cached: LexiconIndex | null = null;
/** In-flight warm, so a screen opening mid-warm joins it instead of starting a second. */
let inFlight: Promise<LexiconIndex> | null = null;

/** The index if it is already built, or null. Never triggers a load. */
export function peekLexicon(): LexiconIndex | null {
  return cached;
}

export function loadLexicon(): Promise<LexiconIndex> {
  if (cached) return Promise.resolve(cached);
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      const db = await getBibleDb();
      const entries = await listStrongsForBrowse(db);
      const { rows, letterIndex } = buildLexiconRows(entries);
      cached = { entries, rows, letterIndex };
      return cached;
    } catch (e) {
      if (__DEV__) console.warn('[lexicon] warm failed', e);
      Sentry.captureException(e);
      // Deliberately not cached: a transient failure should not permanently
      // leave the Words screen empty for the rest of the session.
      return EMPTY;
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}

/** Fire-and-forget warm for startup. */
export function warmLexicon(): void {
  void loadLexicon();
}

/** Test seam. */
export function __resetLexiconCache(): void {
  cached = null;
  inFlight = null;
}
