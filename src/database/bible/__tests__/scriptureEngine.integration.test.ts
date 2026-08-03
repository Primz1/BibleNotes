/**
 * Integration tests against the real, generated bible.db (built by
 * `npm run build:bible`). Skipped automatically when that file hasn't been
 * built locally/in CI yet — see hasBibleDb().
 */
import { getVerseByRef, searchVerses } from '../queries';
import { extractScriptureFromTranscript } from '@/src/features/transcription/extractScripture';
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
      const hits = await extractScriptureFromTranscript(db, transcript, 'WEB');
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
      // should be a strong match — extraction applies the 0.6 overlap gate.
      const transcript =
        'the quick brown fox jumps over the lazy dog while nobody watches today';
      const extracted = await extractScriptureFromTranscript(db, transcript, 'WEB');
      expect(extracted.filter((h) => h.source === 'quotation')).toHaveLength(0);
      void hits; // sanity: query itself doesn't throw
    });

    it('dedupes a quotation that was already captured as a spoken citation', async () => {
      const transcript =
        'Turn to John chapter three verse sixteen: for God so loved the world, ' +
        'that he gave his one and only Son, that whoever believes in him should ' +
        'not perish but have eternal life.';
      const hits = await extractScriptureFromTranscript(db, transcript, 'WEB');
      const johnHits = hits.filter((h) => h.bookId === 43 && h.chapter === 3 && h.verseStart === 16);
      expect(johnHits).toHaveLength(1);
      expect(johnHits[0].source).toBe('spoken-citation');
    });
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
