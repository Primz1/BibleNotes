export const light = {
  bg: '#F9F7F3',
  surface: '#FFFFFF',
  surfaceSunken: '#F2EFE9',
  ink: '#1A1613',
  inkMuted: '#6B6259',
  inkFaint: '#A8A093',
  line: '#E7E2D9',
  accent: '#9B2C2C',
  accentStrong: '#7A1F1F',
  accentTint: '#F4E6E4',
  /** Words of Christ. Deliberately warmer and brighter than `accent`, which
   *  stays reserved for references, verse numbers and selection. */
  redletter: '#BE3620',
  highlight: '#E8B84B',
} as const;

export const dark = {
  bg: '#14110F',
  surface: '#1C1815',
  surfaceSunken: '#100D0B',
  ink: '#ECE6DC',
  inkMuted: '#9A9084',
  inkFaint: '#6A6258',
  line: '#2E2823',
  accent: '#D65A52',
  accentStrong: '#E5766E',
  accentTint: '#241512',
  /** Lifted well clear of `accent` on dark ground — two similar reds are much
   *  harder to tell apart against ink than against paper. */
  redletter: '#F2907F',
  highlight: '#C79A3A',
} as const;

export type ThemeColors = {
  bg: string;
  surface: string;
  surfaceSunken: string;
  ink: string;
  inkMuted: string;
  inkFaint: string;
  line: string;
  accent: string;
  accentStrong: string;
  accentTint: string;
  redletter: string;
  highlight: string;
};

export const fonts = {
  ui: 'HankenGrotesk_400Regular',
  uiMedium: 'HankenGrotesk_500Medium',
  uiSemiBold: 'HankenGrotesk_600SemiBold',
  reading: 'Literata_400Regular',
  readingMedium: 'Literata_500Medium',
  readingItalic: 'Literata_400Regular_Italic',
  mono: 'IBMPlexMono_400Regular',
} as const;

export const space = {
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
} as const;

export const radius = {
  chip: 10,
  button: 12,
  input: 12,
  card: 14,
  pill: 999,
} as const;

export const type = {
  display: { fontSize: 28, lineHeight: 34 },
  screenTitle: { fontSize: 22, lineHeight: 28 },
  section: { fontSize: 17, lineHeight: 22 },
  reading: { fontSize: 17, lineHeight: 28 },
  uiBody: { fontSize: 15, lineHeight: 22 },
  label: { fontSize: 13, lineHeight: 18 },
  micro: { fontSize: 11, lineHeight: 16 },
} as const;

export const motion = {
  fast: 180,
  base: 220,
  verse: 260,
} as const;

export const shadow = {
  floating: {
    shadowColor: '#1A1613',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 4,
  },
} as const;
