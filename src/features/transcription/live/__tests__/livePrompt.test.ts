import {
  LIVE_WHISPER_PROMPT,
  LIVE_WHISPER_SEED,
  ROLLING_PROMPT_WORDS,
  buildLivePrompt,
} from '../livePrompt';

describe('buildLivePrompt', () => {
  it('uses the full static prompt when mode is static', () => {
    expect(buildLivePrompt('static', 'ignore me')).toBe(LIVE_WHISPER_PROMPT);
  });

  it('falls back to the full static prompt when rolling has no prior text', () => {
    expect(buildLivePrompt('rolling', '')).toBe(LIVE_WHISPER_PROMPT);
    expect(buildLivePrompt('rolling', '   ')).toBe(LIVE_WHISPER_PROMPT);
  });

  it('prefixes the seed and keeps only the last N words when rolling', () => {
    const words = Array.from({ length: ROLLING_PROMPT_WORDS + 10 }, (_, i) => `w${i}`);
    const prompt = buildLivePrompt('rolling', words.join(' '));
    expect(prompt.startsWith(LIVE_WHISPER_SEED)).toBe(true);
    expect(prompt).toContain('w10');
    expect(prompt).not.toContain('w0');
    expect(prompt).toContain(`w${ROLLING_PROMPT_WORDS + 9}`);
  });

  it('names the books that tiny.en garbled in Phase 0', () => {
    expect(LIVE_WHISPER_PROMPT).toMatch(/First Samuel/);
    expect(LIVE_WHISPER_SEED).toMatch(/First Samuel/);
  });
});
