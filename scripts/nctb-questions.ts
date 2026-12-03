/**
 * Real NCTB textbook questions: reads the ingested pages of a book (`bookPages`), finds the
 * end-of-chapter exercise pages, sends each page to POST /questions/extract (AI service
 * /v1/documents/questions), maps every question to the book's chapter (page range) and the
 * closest topic, and saves it as PUBLISHED with source "NCTB পাঠ্যবই, পৃষ্ঠা N".
 *
 * Rerunnable: finished pages are remembered in storage/nctb/questions-<bookId>.progress.json,
 * ids are derived from the stem (q-nctb-…), and a stem already in the bank is skipped (dedupe).
 * When Gemini's daily quota is used up (DAILY_QUOTA_EXHAUSTED) it stops cleanly; run it again
 * after the quota resets and it continues where it stopped.
 *
 *   API=http://localhost:4000/api/v1 ADMIN=super@shikkha.ai PASSWORD=… \
 *     npx tsx scripts/nctb-questions.ts [bookId] [--list] [--pages=210-230] [--redo] [--status=draft]
 *
 *   bookId     default book-ssc-physics-bn
 *   --list     only print the exercise pages it would use (no AI calls)
 *   --pages    only these pages (e.g. 120-125,300)
 *   --redo     forget the progress file
 *   --status   save as this status instead of published (e.g. draft to review first)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Api, ApiError, sleep } from './lib/api.js';
import { findRecord, insertMany, loadCollection, pool, audit, type Json } from './lib/db.js';
import {
  asciiDigits,
  exercisePages,
  normalizeStem,
  overlap,
  stemHash,
  tokens,
} from './lib/question-rules.js';

const args = process.argv.slice(2);
const opt = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const bookId = args.find((a) => !a.startsWith('--')) ?? 'book-ssc-physics-bn';
const listOnly = args.includes('--list');
const status = opt('status') ?? 'published';
const pageFilter = opt('pages')
  ? new Set(
      opt('pages')!
        .split(',')
        .flatMap((r) => {
          const [a, b] = r.split('-').map(Number);
          return Array.from({ length: (b || a) - a + 1 }, (_, i) => a + i);
        }),
    )
  : undefined;

interface Page {
  pageNumber: number;
  heading?: string;
  body: string;
  jobId: string;
  createdAt: string;
}
interface ChapterRef {
  startPage: number;
  endPage: number;
  chapterId?: string;
}
interface Book {
  id: string;
  subjectId: string;
  levelCode: string;
  title: { bn: string };
  chapters: ChapterRef[];
}
interface Extracted {
  type: string;
  chapterId: string;
  stem: string;
  options?: { id: string; text: string }[];
  correctOptionId?: string;
  correctBoolean?: boolean;
  cqParts?: unknown[];
  answer: string;
  explanation: string;
  marks: number;
  difficulty: string;
}

const bnNum = (n: number) => String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
const progressFile = `storage/nctb/questions-${bookId}.progress.json`;

try {
  const book =
    (await findRecord<Book>('books', bookId)) ??
    (() => {
      throw new Error(`Book ${bookId} not found`);
    })();
  // Several ingestion jobs may have read the same page: keep the newest reading.
  const latest = new Map<number, Page>();
  for (const p of await pool
    .query<{ data: Page }>(
      `SELECT data FROM records WHERE collection = 'bookPages' AND scope = '' AND data->>'bookId' = $1`,
      [bookId],
    )
    .then((r) => r.rows.map((x) => x.data))) {
    const cur = latest.get(p.pageNumber);
    if (!cur || cur.createdAt < p.createdAt) latest.set(p.pageNumber, p);
  }
  const pages = [...latest.values()].sort((a, b) => a.pageNumber - b.pageNumber);
  if (!pages.length)
    throw new Error(`No ingested pages for ${bookId}; run scripts/ingest-nctb.sh first`);

  const chapterStarts = new Set(book.chapters.map((c) => c.startPage));
  let targets = exercisePages(pages, chapterStarts);
  if (pageFilter)
    targets = pageFilter.size ? [...pageFilter].filter((n) => latest.has(n)) : targets;
  console.log(
    `${book.title.bn} (${bookId}): ${pages.length} pages, ${targets.length} exercise pages`,
  );
  console.log(`  ${targets.join(', ')}`);
  if (listOnly) process.exit(0);

  mkdirSync('storage/nctb', { recursive: true });
  const progress: { done: number[]; saved: number; skipped: number } =
    existsSync(progressFile) && !args.includes('--redo')
      ? (JSON.parse(readFileSync(progressFile, 'utf8')) as typeof progress)
      : { done: [], saved: 0, skipped: 0 };
  const save = () => writeFileSync(progressFile, JSON.stringify(progress, null, 2));

  const [existing, topics, passages, chapters] = await Promise.all([
    loadCollection<{ id: string; subjectId: string; stem: string }>('questions'),
    loadCollection<{ id: string; chapterId: string; title: { bn: string; en: string } }>('topics'),
    pool
      .query<{ data: { chapterId: string; topicId?: string; text: string } }>(
        `SELECT data FROM records WHERE collection = 'kbPassages' AND scope = '' AND data->>'documentId' = $1`,
        [bookId],
      )
      .then((r) => r.rows.map((x) => x.data)),
    loadCollection<{ id: string; subjectId: string; examRelevance?: string }>('chapters'),
  ]);
  const seen = new Set(
    existing.filter((q) => q.subjectId === book.subjectId).map((q) => normalizeStem(q.stem)),
  );
  const chapterById = new Map(chapters.map((c) => [c.id, c]));
  const topicTokens = topics.map((t) => ({ ...t, tok: tokens(`${t.title.bn} ${t.title.en}`) }));
  const passageTokens = passages
    .filter((p) => p.topicId)
    .map((p) => ({ ...p, tok: tokens(p.text) }));

  const chapterOf = (page: number, aiChapter: string) =>
    book.chapters.find((c) => c.chapterId && page >= c.startPage && page <= c.endPage)?.chapterId ??
    (chapterById.has(aiChapter) ? aiChapter : (book.chapters[0]?.chapterId ?? ''));
  const topicOf = (chapterId: string, text: string) => {
    const tok = tokens(text);
    const own = topicTokens.filter((t) => t.chapterId === chapterId);
    const best = own
      .map((t) => ({ id: t.id, s: overlap(tok, t.tok) }))
      .sort((a, b) => b.s - a.s)[0];
    if (best && best.s > 0) return best.id;
    // No title words in common: use the topic of the most similar textbook passage.
    const p = passageTokens
      .filter((x) => x.chapterId === chapterId)
      .map((x) => ({ id: x.topicId, s: overlap(tok, x.tok) }))
      .sort((a, b) => b.s - a.s)[0];
    return p && p.s > 1 ? p.id : own[0]?.id;
  };

  const api = new Api();
  await api.login();
  const short = bookId.replace(/^book-/, '').replace(/-bn$/, '');

  for (const n of targets) {
    if (progress.done.includes(n)) continue;
    const page = latest.get(n)!;
    // The next page's start, so a creative question split across pages is not cut in half.
    const next = latest.get(n + 1);
    const text = `[পৃষ্ঠা ${bnNum(n)}]\n${page.heading ? `${page.heading}\n` : ''}${page.body}${
      next ? `\n\n[পরের পৃষ্ঠার শুরু]\n${next.body.slice(0, 1200)}` : ''
    }`;
    let res: { questions: Extracted[]; simulated: boolean } | undefined;
    for (let attempt = 0; attempt < 4 && !res; attempt++) {
      try {
        res = await api.call('POST', '/questions/extract', {
          subjectId: book.subjectId,
          text,
          language: 'bn',
        });
      } catch (error) {
        if (error instanceof ApiError && error.code === 'DAILY_QUOTA_EXHAUSTED') {
          save();
          console.log(
            `\n⏸  Gemini daily quota used up at page ${n}. Run this again after it resets; it resumes here.`,
          );
          process.exit(75);
        }
        if (error instanceof ApiError && (error.status === 429 || error.status === 503)) {
          console.log(`  page ${n}: ${error.code}, waiting ${30 * (attempt + 1)}s…`);
          await sleep(30_000 * (attempt + 1));
          continue;
        }
        throw error;
      }
    }
    if (!res) throw new Error(`page ${n}: AI kept failing`);
    if (res.simulated)
      throw new Error(
        'The AI service answered in simulated mode; set AI_PROVIDER=service and a Gemini key',
      );

    const now = new Date().toISOString();
    const fresh: (Json & { id: string })[] = [];
    for (const g of res.questions) {
      const norm = normalizeStem(g.stem);
      if (norm.length < 8 || seen.has(norm)) {
        progress.skipped++;
        continue;
      }
      seen.add(norm);
      const chapterId = chapterOf(n, g.chapterId);
      const objective = g.type === 'mcq' || g.type === 'true_false';
      fresh.push({
        ...g,
        id: `q-nctb-${short}-${stemHash(g.stem)}`,
        levelCode: book.levelCode,
        subjectId: book.subjectId,
        chapterId,
        topicId: topicOf(chapterId, `${g.stem} ${g.answer}`),
        marks: objective ? 1 : g.marks,
        source: { kind: 'textbook', label: `NCTB পাঠ্যবই, পৃষ্ঠা ${bnNum(n)}`, bookId, page: n },
        provenance: 'licensed_sample',
        // Stems are the textbook's; answers were written by the AI, so a teacher should confirm them.
        verification: 'partially_verified',
        examRelevance: chapterById.get(chapterId)?.examRelevance ?? 'high',
        frequency: 1,
        tags: ['NCTB', 'পাঠ্যবই', asciiDigits(`p${n}`)],
        status,
        version: 1,
        versions: [
          {
            version: 1,
            at: now,
            by: 'nctb-questions',
            summary: `Extracted from ${book.title.bn}, page ${n}`,
          },
        ],
        createdAt: now,
        updatedAt: now,
      });
    }
    const added = await insertMany('questions', fresh);
    progress.saved += added;
    progress.done.push(n);
    save();
    console.log(`  page ${n}: ${res.questions.length} found, ${added} saved`);
    await sleep(7_000); // POST /questions/extract allows 10 calls a minute
  }

  await audit(
    'questions.import_nctb',
    `NCTB questions from ${bookId}`,
    `${progress.saved} saved, ${progress.skipped} duplicates skipped, pages ${progress.done.length}/${targets.length}`,
  );
  console.log(
    `✔ Done: ${progress.saved} questions saved (${progress.skipped} duplicates skipped).`,
  );
} finally {
  await pool.end();
}
