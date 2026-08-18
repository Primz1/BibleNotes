/** Bundled public-domain translations only. */
import type { RedLetterMode, RedLetterOrigin } from '@/src/features/bible/redLetter';

export type TranslationInfo = {
  id: string;
  name: string;
  shortName: string;
  license: string;
  blurb: string;
  /**
   * Best red-letter resolution this translation can offer. Kept alongside
   * `redLetterOrigin` rather than merged into one enum: resolution and
   * provenance are independent questions, and conflating them hides whether
   * a partial span came from the source or from us.
   */
  redLetterMode: RedLetterMode;
  /** Only meaningful when the mode is not 'none'. */
  redLetterOrigin?: RedLetterOrigin;
};

export const TRANSLATIONS: TranslationInfo[] = [
  {
    id: 'WEB',
    name: 'World English Bible',
    shortName: 'WEB',
    license: 'Public domain',
    blurb: 'Modern public-domain update of the ASV',
    redLetterMode: 'span',
    redLetterOrigin: 'native',
  },
  {
    id: 'WEBBE',
    name: 'World English Bible (British)',
    shortName: 'WEBBE',
    license: 'Public domain',
    blurb: 'WEB with British spelling',
    redLetterMode: 'span',
    redLetterOrigin: 'native',
  },
  {
    id: 'BSB',
    name: 'Berean Standard Bible',
    shortName: 'BSB',
    license: 'Public domain',
    blurb: 'Contemporary, readable',
    redLetterMode: 'span',
    redLetterOrigin: 'native',
  },
  {
    id: 'ASV',
    name: 'American Standard Version',
    shortName: 'ASV',
    license: 'Public domain',
    blurb: '1901 formal English',
    redLetterMode: 'none',
  },
  {
    id: 'KJV',
    name: 'King James Version',
    shortName: 'KJV',
    license: 'Public domain',
    blurb: '1611/1769 classic',
    redLetterMode: 'span',
    redLetterOrigin: 'native',
  },
];

/** Fallback whenever a stored or remembered translation can't be trusted. */
export const DEFAULT_TRANSLATION = 'WEB';

/** Base translation the interlinear alignment is built against. */
export const INTERLINEAR_TRANSLATION = 'BSB';

export function getTranslation(id: string): TranslationInfo {
  return TRANSLATIONS.find((t) => t.id === id) ?? TRANSLATIONS[0];
}

/** Whether to offer the red-letter toggle at all for this translation. */
export function supportsRedLetter(id: string): boolean {
  return getTranslation(id).redLetterMode !== 'none';
}

export function isKnownTranslation(id: string): boolean {
  return TRANSLATIONS.some((t) => t.id === id);
}

export function nextTranslation(id: string): string {
  const i = TRANSLATIONS.findIndex((t) => t.id === id);
  return TRANSLATIONS[(i + 1) % TRANSLATIONS.length]?.id ?? 'WEB';
}
