import { expandWordForms } from '@/src/features/study/stem';

describe('expandWordForms', () => {
  it('includes common love inflections', () => {
    const forms = expandWordForms('love');
    expect(forms).toEqual(expect.arrayContaining(['love', 'loves', 'loved', 'loving']));
  });

  it('handles irregulars', () => {
    const forms = expandWordForms('give');
    expect(forms).toEqual(expect.arrayContaining(['give', 'gave', 'given', 'giving']));
  });

  it('strips punctuation', () => {
    expect(expandWordForms('“Peace,”')).toEqual(expect.arrayContaining(['peace']));
  });
});
