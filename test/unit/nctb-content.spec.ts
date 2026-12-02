import {
  catalogSeed,
  loadFrontendSeed,
  withNctbContent,
  type NctbContent,
} from '../../src/database/seeds/frontend-seed.js';
import { join } from 'node:path';
import { findPdfLink, NCTB_BOOKS } from '../../scripts/lib/nctb-books.js';

const content: NctbContent = {
  exportedAt: '2026-12-02T00:00:00.000Z',
  bookIds: ['book-ssc-physics-bn'],
  collections: {
    books: [{ id: 'book-ssc-physics-bn', subjectId: 'ssc-physics', publisher: 'NCTB' }],
    bookPages: [{ id: 'bp-1', bookId: 'book-ssc-physics-bn', pageNumber: 1, body: 'x' }],
    kbPassages: [{ id: 'kb-real-1', documentId: 'book-ssc-physics-bn', text: 'real' }],
    questions: [{ id: 'q-nctb-ssc-physics-abc', subjectId: 'ssc-physics', status: 'published' }],
  },
};

describe('NCTB seed content', () => {
  const full = loadFrontendSeed(
    join(process.cwd(), 'prisma', 'seed-data', 'frontend-seed.json.gz'),
  );

  it('replaces the synthetic book and its passages in the demo seed', () => {
    const seed = withNctbContent(full, content);
    expect(seed.collections.books.find((b) => b.id === 'book-ssc-physics-bn')).toMatchObject({
      publisher: 'NCTB',
    });
    expect(seed.collections.books).toHaveLength(full.collections.books.length);
    const physics = seed.collections.kbPassages.filter(
      (p) => p.documentId === 'book-ssc-physics-bn',
    );
    expect(physics.map((p) => p.id)).toEqual(['kb-real-1']);
    expect(seed.collections.bookPages).toHaveLength(1);
    expect(seed.collections.questions).toHaveLength(full.collections.questions.length + 1);
  });

  it('adds only the textbook questions to the catalog seed', () => {
    const seed = withNctbContent(catalogSeed(full, { email: 'a@b.co' }), content);
    expect(seed.collections.questions.map((q) => q.id)).toEqual(['q-nctb-ssc-physics-abc']);
    expect(seed.collections.users).toHaveLength(1);
  });

  it('finds the Bangla-version PDF in an NCTB download table', () => {
    const html = `<table><tr><td>৯</td><td>পদার্থবিজ্ঞান</td><td><a href="https://drive.egovcloud.gov.bd/index.php/s/AAA111">লিংক-২</a></td><td>Physics</td><td><a href="https://drive.egovcloud.gov.bd/index.php/s/EEE999">2</a></td></tr>
      <tr><td>৬</td><td>গণিত</td><td><a href="https://x.gov.bd/math.pdf">১</a></td></tr>
      <tr><td>১২</td><td>উচ্চতর গণিত</td><td><a href="https://drive.egovcloud.gov.bd/index.php/s/HHH222">২</a></td></tr></table>`;
    expect(findPdfLink(html, 'পদার্থবিজ্ঞান')).toBe(
      'https://drive.egovcloud.gov.bd/index.php/s/AAA111/download',
    );
    expect(findPdfLink(html, 'গণিত')).toBe('https://x.gov.bd/math.pdf');
    expect(findPdfLink(html, 'রসায়ন')).toBeUndefined();
  });

  it('maps every NCTB book to a seeded book and subject', () => {
    const books = new Set(full.collections.books.map((b) => String(b.id)));
    const subjects = new Set(full.collections.subjects.map((s) => String(s.id)));
    for (const b of NCTB_BOOKS) {
      expect(books.has(b.bookId)).toBe(true);
      expect(subjects.has(b.subjectId)).toBe(true);
    }
  });
});
