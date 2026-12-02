import {
  classifyJunk,
  exercisePages,
  normalizeStem,
  stemHash,
  templateKey,
} from '../../scripts/lib/question-rules.js';

const q = (id: string, stem: string, extra: Record<string, string> = {}) => ({
  id,
  subjectId: 'ssc-physics',
  stem,
  status: 'published',
  provenance: 'synthetic_sample',
  ...extra,
});

describe('question rules', () => {
  it('normalises Bangla digits, LaTeX spacing and punctuation', () => {
    expect(normalizeStem('বেগ $২০\\,\\text{m s}^{-1}$ হলে?')).toBe(
      normalizeStem('বেগ 20 m s -1 হলে'),
    );
    expect(stemHash('ত্বরণ কী?')).toBe(stemHash('  ত্বরণ কী। '));
    expect(templateKey('$5\\,\\text{kg}$ ভরে $3$ ত্বরণ')).toBe(
      templateKey('$9\\,\\text{kg}$ ভরে $7$ ত্বরণ'),
    );
  });

  it('archives template stems, extra numeric clones and duplicates only', () => {
    const clones = Array.from({ length: 6 }, (_, i) =>
      q(`q-gen-${i + 1}`, `$${i + 2}\\,\\text{kg}$ ভরের বস্তুতে $${i + 1}$ ত্বরণে বল কত?`),
    );
    const list = [
      q('q-fill-1', '“গতি” অধ্যায়ের অন্তর্ভুক্ত টপিক কোনটি?'),
      q('q-fill-2', 'দূরত্ব ও সরণ — সংক্ষেপে ব্যাখ্যা করো। (Distance)'),
      q('q-phy-1', 'ত্বরণের একক কী?'),
      q('q-phy-2', 'ত্বরণের একক কী?'),
      q('q-real', '“গতি” অধ্যায়ের অন্তর্ভুক্ত টপিক কোনটি?', { provenance: 'licensed_sample' }),
      ...clones,
    ];
    const junk = classifyJunk(list, { protectedIds: new Set(['q-gen-6']) });
    expect(junk.get('q-fill-1')).toBe('meta-topic');
    expect(junk.get('q-fill-2')).toBe('filler-explain');
    expect(junk.get('q-phy-2')).toBe('duplicate');
    expect(junk.has('q-phy-1')).toBe(false);
    expect(junk.has('q-real')).toBe(false);
    // 6 clones, keep 3 (the protected one counts): q-gen-6, q-gen-1, q-gen-2 stay.
    expect(['q-gen-3', 'q-gen-4', 'q-gen-5'].every((id) => junk.get(id) === 'numeric-clone')).toBe(
      true,
    );
    expect(['q-gen-1', 'q-gen-2', 'q-gen-6'].some((id) => junk.has(id))).toBe(false);
  });

  it('finds exercise blocks and stops at the next chapter', () => {
    const pages = [
      { pageNumber: 10, body: 'গতির সমীকরণ নিয়ে আলোচনা' },
      { pageNumber: 11, body: '## অনুশীলনী\nবহুনির্বাচনি প্রশ্ন' },
      { pageNumber: 12, body: '৩. সরণ কী?' },
      { pageNumber: 13, body: '# তৃতীয় অধ্যায়: বল' },
    ];
    expect(exercisePages(pages, new Set([13]))).toEqual([11, 12]);
  });
});
