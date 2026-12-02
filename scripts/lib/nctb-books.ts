/**
 * The NCTB textbooks that map to ShikkhaAI's curriculum subjects, and how to find their PDFs.
 *
 * SSC (Class 9–10, 2026, Bangla version): all from NCTB's official page. HSC (Class 11–12): NCTB
 * publishes only Bangla (সাহিত্যপাঠ), English for Today and ICT; the HSC science, business and
 * civics books are private publishers' books (NCTB-approved, not free), so they are not included.
 */
export interface NctbBook {
  key: string;
  bookId: string;
  subjectId: string;
  level: 'SSC' | 'HSC';
  /** Title in the subject row of NCTB's download page (exact cell text). */
  nctbTitle: string;
  title: string;
  /** Known egovcloud share id (skips the page lookup). */
  share?: string;
}

export const SSC_PAGE = 'https://nctb.gov.bd/pages/static-pages/695b99afc4774958d7b70612';

export const NCTB_BOOKS: NctbBook[] = [
  {
    key: 'physics',
    bookId: 'book-ssc-physics-bn',
    subjectId: 'ssc-physics',
    level: 'SSC',
    nctbTitle: 'পদার্থবিজ্ঞান',
    title: 'পদার্থবিজ্ঞান',
    share: 'KOdI1T0gyhPiFRz',
  },
  {
    key: 'chemistry',
    bookId: 'book-ssc-chemistry-bn',
    subjectId: 'ssc-chemistry',
    level: 'SSC',
    nctbTitle: 'রসায়ন',
    title: 'রসায়ন',
    share: 'sDHVsdQgt7dVQzO',
  },
  {
    key: 'biology',
    bookId: 'book-ssc-biology-bn',
    subjectId: 'ssc-biology',
    level: 'SSC',
    nctbTitle: 'জীববিজ্ঞান',
    title: 'জীববিজ্ঞান',
    share: 'MCyVlYL9pnrc5gy',
  },
  {
    key: 'math',
    bookId: 'book-ssc-math-bn',
    subjectId: 'ssc-math',
    level: 'SSC',
    nctbTitle: 'গণিত',
    title: 'সাধারণ গণিত',
    share: 'HwrCrAtDhb9K484',
  },
  {
    key: 'higher-math',
    bookId: 'book-ssc-higher-math-bn',
    subjectId: 'ssc-higher-math',
    level: 'SSC',
    nctbTitle: 'উচ্চতর গণিত',
    title: 'উচ্চতর গণিত',
    share: 'iSz6xhjfGbQnu4G',
  },
  {
    key: 'bangla-1',
    bookId: 'book-ssc-bangla-1-bn',
    subjectId: 'ssc-bangla-1',
    level: 'SSC',
    nctbTitle: 'বাংলা সাহিত্য',
    title: 'বাংলা সাহিত্য',
  },
  {
    key: 'bangla-2',
    bookId: 'book-ssc-bangla-2-bn',
    subjectId: 'ssc-bangla-2',
    level: 'SSC',
    nctbTitle: 'বাংলা ভাষার ব্যাকরণ ও নির্মিতি',
    title: 'বাংলা ভাষার ব্যাকরণ ও নির্মিতি',
  },
  {
    key: 'english-1',
    bookId: 'book-ssc-english-1-bn',
    subjectId: 'ssc-english-1',
    level: 'SSC',
    nctbTitle: 'English For Today',
    title: 'English For Today',
  },
  {
    key: 'english-2',
    bookId: 'book-ssc-english-2-bn',
    subjectId: 'ssc-english-2',
    level: 'SSC',
    nctbTitle: 'English Grammar and Composition',
    title: 'English Grammar and Composition',
  },
  {
    key: 'ict',
    bookId: 'book-ssc-ict-bn',
    subjectId: 'ssc-ict',
    level: 'SSC',
    nctbTitle: 'তথ্য ও যোগাযোগ প্রযুক্তি',
    title: 'তথ্য ও যোগাযোগ প্রযুক্তি',
  },
  {
    key: 'accounting',
    bookId: 'book-ssc-accounting-bn',
    subjectId: 'ssc-accounting',
    level: 'SSC',
    nctbTitle: 'হিসাববিজ্ঞান',
    title: 'হিসাববিজ্ঞান',
  },
  {
    key: 'finance',
    bookId: 'book-ssc-finance-bn',
    subjectId: 'ssc-finance',
    level: 'SSC',
    nctbTitle: 'ফিন্যান্স ও ব্যাংকিং',
    title: 'ফিন্যান্স ও ব্যাংকিং',
  },
  {
    key: 'economics',
    bookId: 'book-ssc-economics-bn',
    subjectId: 'ssc-economics',
    level: 'SSC',
    nctbTitle: 'অর্থনীতি',
    title: 'অর্থনীতি',
  },
  {
    key: 'history',
    bookId: 'book-ssc-history-bn',
    subjectId: 'ssc-history',
    level: 'SSC',
    nctbTitle: 'বাংলাদেশের ইতিহাস ও বিশ্বসভ্যতা',
    title: 'বাংলাদেশের ইতিহাস ও বিশ্বসভ্যতা',
  },
  {
    key: 'geography',
    bookId: 'book-ssc-geography-bn',
    subjectId: 'ssc-geography',
    level: 'SSC',
    nctbTitle: 'ভূগোল ও পরিবেশ',
    title: 'ভূগোল ও পরিবেশ',
  },
  {
    key: 'civics',
    bookId: 'book-ssc-civics-bn',
    subjectId: 'ssc-civics',
    level: 'SSC',
    nctbTitle: 'পৌরনীতি ও নাগরিকতা',
    title: 'পৌরনীতি ও নাগরিকতা',
  },
  {
    key: 'hsc-bangla',
    bookId: 'book-hsc-bangla-bn',
    subjectId: 'hsc-bangla',
    level: 'HSC',
    nctbTitle: 'সাহিত্যপাঠ',
    title: 'সাহিত্যপাঠ',
  },
  {
    key: 'hsc-english',
    bookId: 'book-hsc-english-bn',
    subjectId: 'hsc-english',
    level: 'HSC',
    nctbTitle: 'English for Today',
    title: 'English for Today',
  },
  {
    key: 'hsc-ict',
    bookId: 'book-hsc-ict-bn',
    subjectId: 'hsc-ict',
    level: 'HSC',
    nctbTitle: 'তথ্য ও যোগাযোগ প্রযুক্তি',
    title: 'তথ্য ও যোগাযোগ প্রযুক্তি',
  },
];

/** HSC subjects that stay on synthetic content (no free NCTB book). */
export const NO_NCTB_BOOK = [
  'hsc-physics',
  'hsc-chemistry',
  'hsc-biology',
  'hsc-higher-math',
  'hsc-accounting',
  'hsc-finance',
  'hsc-economics',
  'hsc-civics',
];

const EGOV = /drive\.egovcloud\.gov\.bd\/index\.php\/s\/([A-Za-z0-9]+)/;

export const shareUrl = (share: string) =>
  `https://drive.egovcloud.gov.bd/index.php/s/${share}/download`;

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Finds the Bangla-version PDF link of a book in an NCTB download page: the table row with a
 * cell whose text is exactly `title`; its first egovcloud share (else first .pdf link) is the
 * Bangla version.
 */
export function findPdfLink(html: string, title: string): string | undefined {
  for (const row of html.split(/<tr[\s>]/i).slice(1)) {
    const cells = row
      .split(/(?=<t[dh][\s>])/i)
      .slice(1)
      .map(text);
    if (!cells.some((c) => c.toLowerCase() === title.toLowerCase())) continue;
    const egov = EGOV.exec(row);
    if (egov) return shareUrl(egov[1]);
    const pdf = /href="([^"]+\.pdf)"/i.exec(row);
    if (pdf) return pdf[1];
  }
  return undefined;
}
