import { noteHasScriptureRef, sameScriptureRef } from '../scriptureRefs';
import type { Block } from '@/src/types/blocks';

describe('sameScriptureRef', () => {
  it('matches equivalent references', () => {
    expect(sameScriptureRef('John 3:16', 'jn 3:16')).toBe(true);
    expect(sameScriptureRef('John 3:16', 'John 3:17')).toBe(false);
  });
});

describe('noteHasScriptureRef', () => {
  const blocks: Block[] = [
    { id: 'p1', type: 'paragraph', text: 'Intro' },
    { id: 's1', type: 'scripture', refId: 'r1', label: 'John 3:16', note: '' },
  ];

  it('detects an existing verse', () => {
    expect(noteHasScriptureRef(blocks, 'jn 3:16')).toBe(true);
  });

  it('allows a different verse', () => {
    expect(noteHasScriptureRef(blocks, 'Romans 8:28')).toBe(false);
  });
});
