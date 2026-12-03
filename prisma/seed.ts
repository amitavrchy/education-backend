/**
 * Seeds the database from prisma/seed-data/frontend-seed.json.gz (produced by `npm run seed:export`).
 *
 * SEED_MODE=demo (default): every demo account gets SEED_DEMO_PASSWORD; with AUTH_DEMO_MODE=true
 * they also accept any password except "wrongpass" (like the frontend mock).
 * SEED_MODE=catalog (production): curriculum, boards, books, plans and one super admin
 * (SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD). No demo users, payments or attempts.
 *
 *   npm run db:seed                         keep existing rows, add missing ones
 *   npm run db:seed -- --reset              wipe records/documents/sessions first
 *   SEED_MODE=catalog npm run db:seed       catalog only (allowed in production)
 *   npm run db:seed -- --mode=catalog       same
 */
import 'dotenv/config';
import { join } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PasswordHasherService } from '../src/modules/auth/services/password-hasher.service.js';
import {
  loadFrontendSeed,
  loadNctbContent,
  seedFrontendData,
  type SeedMode,
} from '../src/database/seeds/frontend-seed.js';
import { PrismaClient } from '../src/generated/prisma/client.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is not set');
const modeArg = process.argv.find((a) => a.startsWith('--mode='))?.slice('--mode='.length);
const mode = (modeArg ?? process.env.SEED_MODE ?? 'demo') as SeedMode;
if (mode !== 'demo' && mode !== 'catalog') throw new Error(`Unknown seed mode "${String(mode)}"`);
if (
  mode === 'demo' &&
  process.env.NODE_ENV === 'production' &&
  !process.argv.includes('--allow-production')
) {
  throw new Error(
    'Refusing to load demo data into production (pass --allow-production to override).',
  );
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
const password =
  mode === 'catalog'
    ? process.env.SEED_ADMIN_PASSWORD
    : (process.env.SEED_DEMO_PASSWORD ?? 'demo-password-123');
if (!password || password.length < (mode === 'catalog' ? 12 : 8))
  throw new Error('Set SEED_ADMIN_PASSWORD (12+ characters) for the catalog super admin');

try {
  const seed = loadFrontendSeed(join(import.meta.dirname, 'seed-data', 'frontend-seed.json.gz'));
  const passwordHash = await new PasswordHasherService().hash(password);
  const res = await seedFrontendData(prisma, seed, {
    passwordHash,
    reset: process.argv.includes('--reset'),
    mode,
    content: loadNctbContent(join(import.meta.dirname, 'seed-data', 'nctb-content.json.gz')),
    admin: { email: process.env.SEED_ADMIN_EMAIL ?? 'super@shikkha.ai' },
  });
  console.log(
    `✔ [${mode}] ${res.users} accounts, ${res.records} records, ${res.documents} documents`,
  );
} finally {
  await prisma.$disconnect();
}
