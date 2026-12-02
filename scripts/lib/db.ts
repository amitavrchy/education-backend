/**
 * Minimal Postgres access for maintenance scripts: reads and writes `records` rows directly
 * (DATABASE_URL from .env). Use only for one-off/admin jobs; the API is the normal path.
 */
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import pg from 'pg';

export type Json = Record<string, unknown>;

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set (education-backend/.env)');
export const pool = new pg.Pool({ connectionString: url.replace(/\?schema=.*$/, ''), max: 4 });

export async function loadCollection<T = Json>(collection: string, scope = ''): Promise<T[]> {
  const res = await pool.query<{ data: T }>(
    'SELECT data FROM records WHERE collection = $1 AND scope = $2',
    [collection, scope],
  );
  return res.rows.map((r) => r.data);
}

export async function findRecord<T = Json>(collection: string, id: string, scope = '') {
  const res = await pool.query<{ data: T }>(
    'SELECT data FROM records WHERE collection = $1 AND scope = $2 AND id = $3',
    [collection, scope, id],
  );
  return res.rows[0]?.data;
}

/** Replaces the JSON of existing rows (one transaction). */
export async function updateMany(collection: string, items: (Json & { id: string })[], scope = '') {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const item of items)
      await client.query(
        'UPDATE records SET data = $4, updated_at = now() WHERE collection = $1 AND scope = $2 AND id = $3',
        [collection, scope, item.id, JSON.stringify(item)],
      );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/** Inserts rows; existing ids are left untouched. Returns how many were new. */
export async function insertMany(collection: string, items: (Json & { id: string })[], scope = '') {
  let n = 0;
  for (const item of items) {
    const res = await pool.query(
      `INSERT INTO records (collection, scope, id, data, created_at, updated_at)
       VALUES ($1, $2, $3, $4, now(), now()) ON CONFLICT DO NOTHING`,
      [collection, scope, item.id, JSON.stringify(item)],
    );
    n += res.rowCount ?? 0;
  }
  return n;
}

/** Appends a server-style audit log entry (Admin → Audit logs). */
export async function audit(action: string, label: string, details: string) {
  const id = `al-${Date.now().toString(36)}${randomBytes(4).toString('hex')}`;
  await insertMany('auditLogs', [
    {
      id,
      at: new Date().toISOString(),
      actor: { id: 'system', name: 'Maintenance script', role: 'super_admin' },
      category: 'content',
      action,
      target: { type: 'questions', id: action, label },
      details,
      ip: '127.0.0.1',
    },
  ]);
}
