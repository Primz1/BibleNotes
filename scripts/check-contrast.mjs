/**
 * Headless WCAG contrast check for src/theme/tokens.ts — no device needed.
 * Computes relative luminance / contrast ratio per WCAG 2.x and asserts the
 * text/background pairs actually used in the app meet 4.5:1 (normal text).
 * Run: node scripts/check-contrast.mjs
 */
import { light, dark } from '../src/theme/tokens.ts';

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function channelLuminance(c) {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

function contrastRatio(hexA, hexB) {
  const lA = relativeLuminance(hexA);
  const lB = relativeLuminance(hexB);
  const lighter = Math.max(lA, lB);
  const darker = Math.min(lA, lB);
  return (lighter + 0.05) / (darker + 0.05);
}

// Text/background pairs actually rendered in the app (normal-text threshold: 4.5:1).
const PAIRS = [
  ['ink', 'bg'],
  ['ink', 'surface'],
  ['ink', 'surfaceSunken'],
  ['inkMuted', 'bg'],
  ['inkMuted', 'surface'],
  ['accent', 'bg'],
  ['accent', 'accentTint'],
  // Words of Christ are body text, so they carry the same 4.5:1 obligation as
  // ink — and they render over the selection wash as well as plain paper.
  ['redletter', 'bg'],
  ['redletter', 'surface'],
  ['redletter', 'accentTint'],
  // Label on a filled accent button — the recorder's "Stop & save" and
  // "Start recording". This is the one direction the list used to miss: every
  // other pair puts ink on paper, and a filled control inverts that. Dark mode
  // is the tight one (dark label on a light salmon accent), so a future tweak
  // to `accent` that looks harmless on light ground gets caught here.
  ['surface', 'accent'],
];

const THRESHOLD = 4.5;
let failed = false;

for (const [themeName, theme] of [['light', light], ['dark', dark]]) {
  console.log(`\n${themeName}:`);
  for (const [fg, bg] of PAIRS) {
    const ratio = contrastRatio(theme[fg], theme[bg]);
    const ok = ratio >= THRESHOLD;
    if (!ok) failed = true;
    console.log(
      `  ${ok ? 'PASS' : 'FAIL'}  ${fg} on ${bg}  (${theme[fg]} / ${theme[bg]})  ${ratio.toFixed(2)}:1`
    );
  }
}

if (failed) {
  console.error(`\nOne or more pairs are below the ${THRESHOLD}:1 normal-text threshold.`);
  process.exitCode = 1;
} else {
  console.log(`\nAll checked pairs meet ${THRESHOLD}:1.`);
}
