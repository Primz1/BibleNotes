/** Lightweight English inflection expansion for the English→Strong's bridge. */

const IRREGULAR: Record<string, string[]> = {
  be: ['be', 'am', 'is', 'are', 'was', 'were', 'being', 'been'],
  go: ['go', 'goes', 'went', 'going', 'gone'],
  come: ['come', 'comes', 'came', 'coming'],
  do: ['do', 'does', 'did', 'doing', 'done'],
  have: ['have', 'has', 'had', 'having'],
  say: ['say', 'says', 'said', 'saying'],
  make: ['make', 'makes', 'made', 'making'],
  take: ['take', 'takes', 'took', 'taking', 'taken'],
  give: ['give', 'gives', 'gave', 'giving', 'given'],
  know: ['know', 'knows', 'knew', 'knowing', 'known'],
  see: ['see', 'sees', 'saw', 'seeing', 'seen'],
  love: ['love', 'loves', 'loved', 'loving', 'lovest', 'loveth'],
  fear: ['fear', 'fears', 'feared', 'fearing', 'fearest'],
  believe: ['believe', 'believes', 'believed', 'believing'],
  faith: ['faith', 'faiths'],
  grace: ['grace', 'graces'],
  peace: ['peace', 'peaces'],
  joy: ['joy', 'joys', 'joyful'],
  hope: ['hope', 'hopes', 'hoped', 'hoping'],
  sin: ['sin', 'sins', 'sinned', 'sinning'],
  save: ['save', 'saves', 'saved', 'saving'],
  glory: ['glory', 'glories', 'gloried', 'glorifying'],
};

function stripPunct(word: string): string {
  return word.toLowerCase().replace(/[^a-z]/g, '');
}

/** Expand a query word into a small set of surface forms to match against verse_words. */
export function expandWordForms(query: string): string[] {
  const raw = stripPunct(query.trim().split(/\s+/)[0] ?? '');
  if (!raw || raw.length < 2) return raw ? [raw] : [];

  const forms = new Set<string>([raw]);
  const irregular = IRREGULAR[raw];
  if (irregular) {
    for (const f of irregular) forms.add(f);
    return [...forms];
  }

  forms.add(`${raw}s`);
  forms.add(`${raw}es`);
  forms.add(`${raw}ed`);
  forms.add(`${raw}ing`);
  forms.add(`${raw}est`);
  forms.add(`${raw}eth`);

  if (raw.endsWith('e')) {
    forms.add(`${raw}d`);
    forms.add(`${raw.slice(0, -1)}ing`);
  } else if (raw.endsWith('y') && raw.length > 2) {
    forms.add(`${raw.slice(0, -1)}ies`);
    forms.add(`${raw.slice(0, -1)}ied`);
  } else if (raw.length >= 3) {
    const last = raw[raw.length - 1];
    const prev = raw[raw.length - 2];
    if (last && prev && !'aeiou'.includes(last) && 'aeiou'.includes(prev)) {
      forms.add(`${raw}${last}ed`);
      forms.add(`${raw}${last}ing`);
    }
  }

  // Stem-ish: drop common suffixes and re-expand.
  for (const suffix of ['ing', 'ed', 'es', 's', 'est', 'eth', 'ly']) {
    if (raw.length > suffix.length + 2 && raw.endsWith(suffix)) {
      const stem = raw.slice(0, -suffix.length);
      forms.add(stem);
      forms.add(`${stem}e`);
      forms.add(`${stem}s`);
      forms.add(`${stem}ed`);
      forms.add(`${stem}ing`);
    }
  }

  return [...forms].filter((f) => f.length >= 2);
}
