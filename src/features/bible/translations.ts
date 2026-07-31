/** Bundled public-domain translations only. */

export type TranslationInfo = {
  id: string;
  name: string;
  shortName: string;
  license: string;
  blurb: string;
};

export const TRANSLATIONS: TranslationInfo[] = [
  {
    id: 'WEB',
    name: 'World English Bible',
    shortName: 'WEB',
    license: 'Public domain',
    blurb: 'Modern public-domain update of the ASV',
  },
  {
    id: 'WEBBE',
    name: 'World English Bible (British)',
    shortName: 'WEBBE',
    license: 'Public domain',
    blurb: 'WEB with British spelling',
  },
  {
    id: 'BSB',
    name: 'Berean Standard Bible',
    shortName: 'BSB',
    license: 'Public domain',
    blurb: 'Contemporary, readable',
  },
  {
    id: 'ASV',
    name: 'American Standard Version',
    shortName: 'ASV',
    license: 'Public domain',
    blurb: '1901 formal English',
  },
  {
    id: 'KJV',
    name: 'King James Version',
    shortName: 'KJV',
    license: 'Public domain',
    blurb: '1611/1769 classic',
  },
];

export function getTranslation(id: string): TranslationInfo {
  return TRANSLATIONS.find((t) => t.id === id) ?? TRANSLATIONS[0];
}

export function nextTranslation(id: string): string {
  const i = TRANSLATIONS.findIndex((t) => t.id === id);
  return TRANSLATIONS[(i + 1) % TRANSLATIONS.length]?.id ?? 'WEB';
}
