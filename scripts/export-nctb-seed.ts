/**
 * Exports the real NCTB content of the database into the bundled seed
 * (prisma/seed-data/nctb-content.json.gz), so a new database starts with it in both seed modes:
 *   - books whose ingestion succeeded (title, chapters/page ranges, NCTB licence)
 *   - their pages (bookPages, newest reading per page) and passages (kbPassages)
 *   - the textbook questions (q-nctb-…, published or not)
 * Embeddings are not exported: the API embeds passages without vectors in the background.
 *
 *   npx tsx scripts/export-nctb-seed.ts
 */
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { pool, type Json } from './lib/db.js';

type Row = Json & { id: string };
const q = async (sql: string, params: unknown[] = []) =>
  (await pool.query<{ data: Row }>(sql, params)).rows.map((r) => r.data);

try {
  const bookIds = (
    await pool.query<{ id: string }>(
      `SELECT DISTINCT data->>'bookId' AS id FROM records
       WHERE collection = 'ingestionJobs' AND scope = '' AND data->>'stageStatus' = 'succeeded'
       AND COALESCE(data->>'fileId', '') <> ''`,
    )
  ).rows.map((r) => r.id);
  if (!bookIds.length) throw new Error('No published ingestion jobs yet; nothing to export');

  const books = await q(
    `SELECT data FROM records WHERE collection = 'books' AND scope = '' AND id = ANY($1)`,
    [bookIds],
  );
  const latest = new Map<string, Row>();
  for (const p of await q(
    `SELECT data FROM records WHERE collection = 'bookPages' AND scope = '' AND data->>'bookId' = ANY($1)`,
    [bookIds],
  )) {
    const key = `${String(p.bookId)}:${String(p.pageNumber)}`;
    const cur = latest.get(key);
    if (!cur || String(cur.createdAt) < String(p.createdAt)) latest.set(key, p);
  }
  const bookPages = [...latest.values()].sort(
    (a, b) =>
      String(a.bookId).localeCompare(String(b.bookId)) ||
      Number(a.pageNumber) - Number(b.pageNumber),
  );
  const kbPassages = await q(
    `SELECT data FROM records WHERE collection = 'kbPassages' AND scope = '' AND data->>'documentId' = ANY($1) ORDER BY id`,
    [bookIds],
  );
  const questions = await q(
    `SELECT data FROM records WHERE collection = 'questions' AND scope = '' AND id LIKE 'q-nctb-%' ORDER BY id`,
  );

  const content = {
    exportedAt: new Date().toISOString(),
    source: 'NCTB 2026 textbooks (nctb.gov.bd), read with Gemini; copyright NCTB',
    bookIds,
    collections: { books, bookPages, kbPassages, questions },
  };
  const file = 'prisma/seed-data/nctb-content.json.gz';
  const gz = gzipSync(JSON.stringify(content), { level: 9 });
  writeFileSync(file, gz);
  console.log(
    `✔ ${file}: ${books.length} books, ${bookPages.length} pages, ${kbPassages.length} passages, ${questions.length} questions (${(gz.length / 1e6).toFixed(1)} MB)`,
  );
  const per = new Map<string, number>();
  for (const x of questions) per.set(String(x.subjectId), (per.get(String(x.subjectId)) ?? 0) + 1);
  console.table(
    books.map((b) => ({
      book: b.id,
      pages: bookPages.filter((p) => p.bookId === b.id).length,
      questions: per.get(String(b.subjectId)) ?? 0,
    })),
  );
} finally {
  await pool.end();
}
