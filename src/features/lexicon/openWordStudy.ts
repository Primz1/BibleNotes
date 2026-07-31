import { getBibleDb } from '@/src/database/bible';
import { getInterlinearDb } from '@/src/database/interlinear';
import { getLexeme } from '@/src/database/interlinear/queries';
import { getStrongs, searchStrongs } from '@/src/database/bible/queries';
import { useLexiconStore } from '@/src/features/lexicon/store';

/**
 * Resolve a tapped word (optional Strong's #) and open the lexicon sheet.
 * Prefers interlinear lexemes, falls back to bible.db Strong's.
 */
export async function openWordStudy(word: string, strongs?: string | null) {
  const cleaned = word.trim();
  if (!cleaned) return;

  const number = strongs?.trim().toUpperCase() || null;
  let entry = null;

  if (number) {
    try {
      const idb = await getInterlinearDb();
      const lex = await getLexeme(idb, number);
      if (lex) {
        entry = {
          number: lex.id,
          lemma: lex.lemma,
          transliteration: lex.translit,
          definition: lex.definition || lex.short_def,
          language: lex.language,
        };
      }
    } catch {
      // interlinear db may still be loading
    }
  }

  if (!entry) {
    const db = await getBibleDb();
    entry = number ? await getStrongs(db, number) : null;
    if (!entry) {
      const needle = cleaned.replace(/[^a-zA-Z]/g, '');
      if (needle.length >= 2) {
        const hits = await searchStrongs(db, needle, 1);
        entry = hits[0] ?? null;
      }
    }
  }

  useLexiconStore.getState().open({ word: cleaned, entry });
}
