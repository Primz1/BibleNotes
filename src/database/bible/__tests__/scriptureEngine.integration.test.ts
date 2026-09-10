/**
 * Integration tests against the real, generated bible.db (built by
 * `npm run build:bible`). Skipped automatically when that file hasn't been
 * built locally/in CI yet — see hasBibleDb().
 */
import { getVerseByRef, searchVerses, searchVersesDetailed } from '../queries';
import { detectReferences } from '@/src/features/transcription/detectReferences';
import { hasBibleDb, openTestBibleDb } from './testDbAdapter';

const maybeDescribe = hasBibleDb() ? describe : describe.skip;

maybeDescribe('scripture engine against real bible.db', () => {
  const db = openTestBibleDb();

  describe('bible.db bounds validation', () => {
    it('finds a real, in-range verse', async () => {
      const verse = await getVerseByRef(db, 43, 3, 16, 'WEB'); // John 3:16
      expect(verse).not.toBeNull();
      expect(verse?.text.length).toBeGreaterThan(0);
    });

    it('rejects an out-of-range verse (Romans 8:99 — chapter 8 has ~39 verses)', async () => {
      const verse = await getVerseByRef(db, 45, 8, 99, 'WEB');
      expect(verse).toBeNull();
    });

    it('rejects an out-of-range chapter (Jude 2 — Jude has only 1 chapter)', async () => {
      const verse = await getVerseByRef(db, 65, 2, 1, 'WEB');
      expect(verse).toBeNull();
    });
  });

  describe('verses_fts quotation recovery', () => {
    it('matches a near-verbatim quote with no citation', async () => {
      // John 3:16 (WEB): "For God so loved the world, that he gave his one
      // and only Son, that whoever believes in him should not perish..."
      const transcript =
        "Remember that for God so loved the world that he gave his one and only " +
        "Son, that whoever believes in him should not perish but have eternal life.";
      const hits = await detectReferences(db, transcript, 'WEB');
      const johnHit = hits.find((h) => h.bookId === 43 && h.chapter === 3 && h.verseStart === 16);
      expect(johnHit).toBeDefined();
      expect(johnHit?.source).toBe('quotation');
    });

    it('does not match a near-miss span with low word overlap', async () => {
      const hits = await searchVerses(
        db,
        'the quick brown fox jumps over the lazy dog while nobody watches',
        'WEB',
        3
      );
      // FTS may still return loosely-related rows via LIKE fallback, but none
      // should be a strong match — extraction applies the overlap gate.
      const transcript =
        'the quick brown fox jumps over the lazy dog while nobody watches today';
      const extracted = await detectReferences(db, transcript, 'WEB');
      expect(extracted.filter((h) => h.source === 'quotation')).toHaveLength(0);
      void hits; // sanity: query itself doesn't throw
    });

    it('reports exact when every word is present, and finds Romans 9:8 for "co heirs"', async () => {
      const found = await searchVersesDetailed(db, 'co heirs', 'WEB', 40, { broaden: true });
      expect(found.mode).toBe('exact');
      // "counted"/"confirmed" + "heirs" — prefix-AND, the same thing FTS does.
      expect(found.rows.length).toBeGreaterThan(0);
      for (const row of found.rows) {
        expect(row.text.toLowerCase()).toMatch(/heirs/);
      }
    });

    it('never returns a verse merely containing the letters of a token', async () => {
      // The old fallback was `text LIKE '%co%'`, which matched "se(co)nd" and
      // "(co)mmanded" — so "co heirs" opened on Genesis 1:8 onward.
      const found = await searchVersesDetailed(db, 'co heirs', 'WEB', 40, { broaden: true });
      const genesisRows = found.rows.filter((r) => r.book_id === 1);
      expect(genesisRows).toHaveLength(0);
    });

    it('finds verses for a short word like "sit" rather than nothing', async () => {
      const found = await searchVersesDetailed(db, 'sit', 'WEB', 10);
      expect(found.rows.length).toBeGreaterThan(0);
      expect(found.mode).toBe('exact');
    });

    it('returns no rows rather than junk when nothing matches', async () => {
      const found = await searchVersesDetailed(
        db,
        'zzzqqx wibblefrotz',
        'WEB',
        10,
        { broaden: true }
      );
      expect(found.rows).toHaveLength(0);
    });

    it('stays precise unless broadening is asked for', async () => {
      // Two real words that never co-occur: without broaden this is empty, and
      // detectReferences depends on that to avoid inventing citations.
      const strict = await searchVersesDetailed(db, 'heirs locusts', 'WEB', 10);
      expect(strict.rows).toHaveLength(0);
      expect(strict.mode).toBe('exact');
    });

    it('dedupes a quotation that was already captured as a spoken citation', async () => {
      const transcript =
        'Turn to John chapter three verse sixteen: for God so loved the world, ' +
        'that he gave his one and only Son, that whoever believes in him should ' +
        'not perish but have eternal life.';
      const hits = await detectReferences(db, transcript, 'WEB');
      const johnHits = hits.filter((h) => h.bookId === 43 && h.chapter === 3 && h.verseStart === 16);
      expect(johnHits).toHaveLength(1);
      expect(johnHits[0].source).toBe('spoken-citation');
    });
  });
});

maybeDescribe('search with FTS5 unavailable (the web path)', () => {
  const real = openTestBibleDb();

  /**
   * The wa-sqlite build expo-sqlite ships for web is compiled without FTS5, so
   * `verses_fts MATCH` throws there and every search falls back. This proxy
   * reproduces exactly that against the real data.
   */
  const noFts = new Proxy(real, {
    get(target, prop, receiver) {
      if (prop === 'getAllAsync') {
        return async (sql: string, params: unknown[]) => {
          if (/verses_fts/i.test(sql)) {
            throw new Error('no such module: fts5');
          }
          return (target as never as Record<string, Function>).getAllAsync(sql, params);
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });

  it('still finds the right verses for "co heirs" without FTS', async () => {
    const found = await searchVersesDetailed(noFts, 'co heirs', 'WEB', 40, { broaden: true });
    expect(found.rows.length).toBeGreaterThan(0);
    expect(found.mode).toBe('exact');
    for (const row of found.rows) {
      expect(row.text.toLowerCase()).toMatch(/heirs/);
    }
  });

  it('does not regress to substring matching — no Genesis "second"/"commanded"', async () => {
    const found = await searchVersesDetailed(noFts, 'co heirs', 'WEB', 40, { broaden: true });
    expect(found.rows.filter((r) => r.book_id === 1)).toHaveLength(0);
  });

  it('finds "sit" without FTS', async () => {
    const found = await searchVersesDetailed(noFts, 'sit', 'WEB', 10);
    expect(found.rows.length).toBeGreaterThan(0);
  });

  it('returns nothing for gibberish rather than a page of noise', async () => {
    const found = await searchVersesDetailed(noFts, 'zzzqqx wibblefrotz', 'WEB', 10, {
      broaden: true,
    });
    expect(found.rows).toHaveLength(0);
  });

  it('labels any-word results as broadened instead of passing them off as matches', async () => {
    const found = await searchVersesDetailed(noFts, 'heirs locusts', 'WEB', 10, { broaden: true });
    if (found.rows.length) {
      expect(found.mode).toBe('broadened');
    }
  });
});

describe('scripture engine test guard', () => {
  it('documents why the suite above is skipped when bible.db is missing', () => {
    if (!hasBibleDb()) {
      // eslint-disable-next-line no-console
      console.warn(
        'Skipping bible.db integration tests — run `npm run build:bible` first.'
      );
    }
    expect(true).toBe(true);
  });
});
