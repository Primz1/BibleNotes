import { LIVE_CHUNK_PARAMS, liveChunkParamsFor } from '../liveChunkParams';

describe('liveChunkParamsFor', () => {
  it('gives every shipped model a hop no larger than its window', () => {
    for (const [id, params] of Object.entries(LIVE_CHUNK_PARAMS)) {
      expect(params.hopMs).toBeGreaterThan(0);
      expect(params.windowMs).toBeGreaterThanOrEqual(params.hopMs);
      void id;
    }
  });

  it('gives larger models longer hops so they can stay ahead of real time', () => {
    const tiny = liveChunkParamsFor('tiny.en');
    const base = liveChunkParamsFor('base.en');
    const small = liveChunkParamsFor('small.en');
    expect(base.hopMs).toBeGreaterThan(tiny.hopMs);
    expect(small.hopMs).toBeGreaterThan(base.hopMs);
  });
});
