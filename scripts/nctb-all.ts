/**
 * Brings every NCTB textbook in scripts/lib/nctb-books.ts into ShikkhaAI, end to end:
 *   1. find the PDF (storage/nctb/<key>-bn.pdf, storage/nctb/links.txt, or NCTB's download page)
 *   2. upload → ingestion job (Gemini reads every page) → auto-approve the review step → published
 *   3. extract the exercise questions (scripts/nctb-questions.ts)
 *   4. export everything to prisma/seed-data/nctb-content.json.gz (scripts/export-nctb-seed.ts)
 *
 * Rerunnable and resumable: books whose job already succeeded are skipped, a failed job is retried,
 * a running one is waited for. When Gemini's daily quota runs out it stops (exit 75); run it again
 * after the reset. Books one at a time (the free tier cannot do two in parallel).
 *
 *   PASSWORD=… npx tsx scripts/nctb-all.ts [key …] [--no-questions] [--no-export] [--only-export]
 *   NCTB_HSC_PAGE=<NCTB class 11–12 page URL>   to find the HSC PDFs (or put them in storage/nctb/)
 *   storage/nctb/links.txt: lines "<key> <pdf url>" override the lookup.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openAsBlob, readFileSync, statSync, writeFileSync } from 'node:fs';
import { Api, ApiError, sleep } from './lib/api.js';
import { pool } from './lib/db.js';
import { findPdfLink, NCTB_BOOKS, SSC_PAGE, shareUrl, type NctbBook } from './lib/nctb-books.js';

const args = process.argv.slice(2);
const keys = args.filter((a) => !a.startsWith('--'));
const books = keys.length ? NCTB_BOOKS.filter((b) => keys.includes(b.key)) : NCTB_BOOKS;
const DIR = 'storage/nctb';
const NCTB = 'জাতীয় শিক্ষাক্রম ও পাঠ্যপুস্তক বোর্ড (NCTB)';
const QUOTA = /quota|RESOURCE_EXHAUSTED|DAILY_QUOTA/i;

interface Job {
  id: string;
  bookId: string;
  stage: string;
  stageStatus: string;
  progress: number;
  pagesProcessed?: number;
  pageCount?: number;
  createdAt: string;
  logs: { message: string }[];
}

const latestJob = async (bookId: string) =>
  (
    await pool.query<{ data: Job }>(
      // Only real uploads (with a stored file): the bundled demo data has sample jobs too.
      `SELECT data FROM records WHERE collection = 'ingestionJobs' AND scope = '' AND data->>'bookId' = $1
       AND COALESCE(data->>'fileId', '') <> '' ORDER BY data->>'createdAt' DESC LIMIT 1`,
      [bookId],
    )
  ).rows[0]?.data;

const pages = new Map<string, string>();
async function page(url: string) {
  if (!pages.has(url)) {
    const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    pages.set(url, res.ok ? await res.text() : '');
  }
  return pages.get(url)!;
}

async function pdfFor(book: NctbBook): Promise<string | undefined> {
  const file = `${DIR}/${book.key}-bn.pdf`;
  if (existsSync(file) && statSync(file).size > 100_000) return file;
  const overrides: Record<string, string> = existsSync(`${DIR}/links.txt`)
    ? (Object.fromEntries(
        readFileSync(`${DIR}/links.txt`, 'utf8')
          .split('\n')
          .map((l) => l.trim().split(/\s+/))
          .filter((p) => p.length === 2),
      ) as Record<string, string>)
    : {};
  let url: string | undefined =
    overrides[book.key] ?? (book.share ? shareUrl(book.share) : undefined);
  if (!url) {
    const from = book.level === 'SSC' ? SSC_PAGE : process.env.NCTB_HSC_PAGE;
    if (from) url = findPdfLink(await page(from).catch(() => ''), book.nctbTitle);
  }
  if (!url) return undefined;
  console.log(`  downloading ${url}`);
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(900_000) });
  const buf = Buffer.from(await res.arrayBuffer());
  if (!res.ok || buf.subarray(0, 5).toString() !== '%PDF-') {
    console.log(`  ✘ not a PDF (${res.status}); put it at ${file} by hand`);
    return undefined;
  }
  writeFileSync(file, buf);
  return file;
}

async function upload(api: Api, book: NctbBook, file: string) {
  const form = new FormData();
  form.append('file', await openAsBlob(file, { type: 'application/pdf' }), `${book.key}-bn.pdf`);
  form.append('bookId', book.bookId);
  form.append('bookTitle', book.title);
  form.append('publisher', NCTB);
  form.append('edition', `২০২৬ শিক্ষাবর্ষ`);
  form.append('licenseType', 'publisher_license');
  form.append('licenseHolder', NCTB);
  form.append(
    'licenseNote',
    'Official NCTB textbook for the 2026 academic year, distributed free by the Government of Bangladesh (nctb.gov.bd). Copyright NCTB.',
  );
  const res = await fetch(`${api.base}/ingestion-jobs/upload`, {
    method: 'POST',
    headers: { authorization: `Bearer ${await api.freshToken()}` },
    body: form,
  });
  const json = (await res.json()) as { data?: Job; code?: string; message?: string };
  if (!res.ok) throw new ApiError(res.status, json.code ?? 'UPLOAD_FAILED', json.message ?? '');
  return json.data!;
}

/** Ingests one book; returns true when published, false to move on, 'quota' to stop. */
async function ingest(api: Api, book: NctbBook): Promise<boolean | 'quota'> {
  let job = await latestJob(book.bookId);
  if (job?.stageStatus === 'succeeded') {
    console.log(`  ✔ already published (job ${job.id})`);
    return true;
  }
  if (!job) {
    const file = await pdfFor(book);
    if (!file) {
      console.log(
        `  ✘ no PDF found. Put it at ${DIR}/${book.key}-bn.pdf or a line "${book.key} <url>" in ${DIR}/links.txt`,
      );
      return false;
    }
    job = await upload(api, book, file);
    console.log(`  job ${job.id} started`);
  }
  const started = Date.now();
  // Transient AI errors (AI_UNAVAILABLE: Gemini busy or timing out) are retried with a growing
  // wait; extraction resumes after the pages it already read, so each retry makes progress.
  const maxRetries = Number(process.env.MAX_RETRIES ?? 8);
  let retries = 0;
  for (;;) {
    job = (await latestJob(book.bookId))!;
    if (job.stageStatus === 'succeeded') {
      console.log(`  ✔ published (${job.pageCount ?? job.pagesProcessed ?? '?'} pages)`);
      return true;
    }
    if (job.stageStatus === 'waiting_review') {
      await api.call('POST', `/ingestion-jobs/${job.id}/approve`);
      console.log('\n  review approved');
    } else if (job.stageStatus === 'failed') {
      const last = job.logs.at(-1)?.message ?? '';
      if (QUOTA.test(last)) {
        console.log(`  ⏸ Gemini quota: ${last}`);
        return 'quota';
      }
      if (retries >= maxRetries) {
        console.log(
          `\n  ✘ ${job.stage} failed ${retries + 1} times: ${last}. Run again later to resume.`,
        );
        return false;
      }
      const wait = Math.min(10, 2 ** retries) * 60_000;
      retries++;
      console.log(
        `\n  ${job.stage} failed (${last}); retry ${retries}/${maxRetries} in ${wait / 60_000} min`,
      );
      await sleep(wait);
      await api.call('POST', `/ingestion-jobs/${job.id}/retry`);
    } else {
      process.stdout.write(
        `\r  ${job.stage} ${job.progress}% · page ${job.pagesProcessed ?? 0}   `,
      );
    }
    if (Date.now() - started > Number(process.env.BOOK_TIMEOUT_H ?? 4) * 3_600_000) {
      console.log('\n  ✘ timed out; run again to keep waiting');
      return false;
    }
    await sleep(30_000);
  }
}

function run(script: string, ...rest: string[]) {
  return (
    spawnSync('npx', ['tsx', script, ...rest], { stdio: 'inherit', env: process.env }).status ?? 1
  );
}

try {
  mkdirSync(DIR, { recursive: true });
  let quota = false;
  if (!args.includes('--only-export')) {
    const api = new Api();
    await api.login();
    const published: NctbBook[] = [];
    for (const book of books) {
      console.log(`\n━━ ${book.level} ${book.title} (${book.bookId})`);
      const res = await ingest(api, book);
      if (res === 'quota') {
        quota = true;
        break;
      }
      if (res) published.push(book);
    }
    if (!args.includes('--no-questions'))
      for (const book of published) {
        console.log(`\n━━ questions: ${book.bookId}`);
        const rc = run('scripts/nctb-questions.ts', book.bookId);
        if (rc === 75) {
          quota = true;
          break;
        }
      }
  }
  if (!args.includes('--no-export')) run('scripts/export-nctb-seed.ts');
  if (quota) {
    console.log(
      '\n⏸ Stopped at the Gemini daily quota. Run this again after it resets; it resumes.',
    );
    process.exitCode = 75;
  }
} finally {
  await pool.end();
}
