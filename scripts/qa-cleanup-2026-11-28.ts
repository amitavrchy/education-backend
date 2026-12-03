/**
 * Removes the data the 28 Nov 2026 QA audit created (QA-AUDIT-2026-11-28.md, "Leftover QA data"),
 * deleted with the owner's approval on 2 Dec 2026:
 *   - challenge chl-mwztm0nzef1f4f14
 *   - support ticket tk-mwztm0q7da3eb1c2 (inside the demo student's supportTickets)
 *   - notifications that mention either of them
 *   - probe tutor conversations (+ their messages) and audio lessons: rows that are NOT in the
 *     bundled seed and were created in the QA window (--from/--to, default 28 Nov 00:00 → 29 Nov
 *     12:00 Asia/Dhaka)
 *
 *   npx tsx scripts/qa-cleanup-2026-11-28.ts            dry run: lists what would go
 *   npx tsx scripts/qa-cleanup-2026-11-28.ts --apply    deletes it (one transaction)
 */
import { join } from 'node:path';
import { loadFrontendSeed } from '../src/database/seeds/frontend-seed.js';
import { pool } from './lib/db.js';

const CHALLENGE = 'chl-mwztm0nzef1f4f14';
const TICKET = 'tk-mwztm0q7da3eb1c2';
const opt = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=')[1];
const from = opt('from') ?? '2026-11-28T00:00:00+06:00';
const to = opt('to') ?? '2026-11-29T12:00:00+06:00';
const apply = process.argv.includes('--apply');

type Row = { collection: string; scope: string; id: string; label: string };

try {
  const seed = loadFrontendSeed(
    join(process.cwd(), 'prisma', 'seed-data', 'frontend-seed.json.gz'),
  );
  const seedIds = new Set(
    Object.values(seed.collections).flatMap((items) => items.map((d) => String(d.id))),
  );

  const q = (sql: string, params: unknown[]) =>
    pool.query<{ collection: string; scope: string; id: string; data: Record<string, unknown> }>(
      sql,
      params,
    );
  const rows: Row[] = [];
  const text = (v: unknown) => (typeof v === 'string' ? v : '');

  for (const r of (
    await q(
      `SELECT collection, scope, id, data FROM records WHERE collection = 'challenges' AND id = $1`,
      [CHALLENGE],
    )
  ).rows)
    rows.push({ ...r, label: 'QA challenge' });
  for (const r of (
    await q(
      `SELECT collection, scope, id, data FROM records WHERE collection = 'notifications' AND (data::text LIKE $1 OR data::text LIKE $2)`,
      [`%${CHALLENGE}%`, `%${TICKET}%`],
    )
  ).rows)
    rows.push({ ...r, label: `notification: ${text(r.data.title).slice(0, 60)}` });

  const probes = (
    await q(
      `SELECT collection, scope, id, data FROM records
       WHERE collection IN ('conversations', 'audioLessons') AND created_at BETWEEN $1 AND $2`,
      [from, to],
    )
  ).rows.filter((r) => !seedIds.has(r.id));
  for (const r of probes)
    rows.push({
      ...r,
      label: `${r.collection === 'audioLessons' ? 'audio lesson' : 'conversation'}: ${text((r.data.title as { bn?: unknown } | undefined)?.bn ?? r.data.title).slice(0, 60)}`,
    });
  const convIds = probes.filter((r) => r.collection === 'conversations').map((r) => r.id);
  const messages = convIds.length
    ? (
        await q(
          `SELECT collection, scope, id, data FROM records WHERE collection = 'messages' AND data->>'conversationId' = ANY($1)`,
          [convIds],
        )
      ).rows
    : [];
  for (const r of messages)
    rows.push({ ...r, label: `message of ${String(r.data.conversationId)}` });

  const owners = (
    await q(
      `SELECT collection, scope, id, data FROM records WHERE collection = 'users' AND data::text LIKE $1`,
      [`%${TICKET}%`],
    )
  ).rows;

  console.log(`QA window ${from} → ${to}`);
  console.table(
    rows.map((r) => ({ collection: r.collection, scope: r.scope, id: r.id, what: r.label })),
  );
  for (const u of owners)
    console.log(`ticket ${TICKET} on user ${u.id} (removed from supportTickets)`);
  if (!rows.length && !owners.length) console.log('Nothing left to clean up.');

  if (apply && (rows.length || owners.length)) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const r of rows)
        await client.query('DELETE FROM records WHERE collection = $1 AND scope = $2 AND id = $3', [
          r.collection,
          r.scope,
          r.id,
        ]);
      for (const u of owners) {
        const data = { ...u.data };
        data.supportTickets = ((data.supportTickets as { id: string }[]) ?? []).filter(
          (t) => t.id !== TICKET,
        );
        await client.query(
          'UPDATE records SET data = $4, updated_at = now() WHERE collection = $1 AND scope = $2 AND id = $3',
          [u.collection, u.scope, u.id, JSON.stringify(data)],
        );
      }
      await client.query('COMMIT');
      console.log(`✔ Deleted ${rows.length} rows${owners.length ? ` and the QA ticket` : ''}.`);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } else if (!apply) console.log('Dry run. Re-run with --apply to delete.');
} finally {
  await pool.end();
}
