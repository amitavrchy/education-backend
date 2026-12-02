import { join } from 'node:path';
import {
  CATALOG_COLLECTIONS,
  catalogSeed,
  loadFrontendSeed,
} from '../../src/database/seeds/frontend-seed.js';

describe('catalog seed (SEED_MODE=catalog)', () => {
  const full = loadFrontendSeed(
    join(process.cwd(), 'prisma', 'seed-data', 'frontend-seed.json.gz'),
  );
  const seed = catalogSeed(full, { email: 'Owner@Example.com' });

  it('keeps only the curriculum, boards, books and plans', () => {
    const keys = Object.keys(seed.collections).filter((k) => k !== 'users');
    expect(keys.every((k) => CATALOG_COLLECTIONS.has(k))).toBe(true);
    for (const k of ['subjects', 'chapters', 'topics', 'boards', 'books', 'plans'])
      expect(seed.collections[k]?.length).toBeGreaterThan(0);
    for (const k of ['payments', 'subscriptions', 'questions', 'institutions', 'notifications'])
      expect(seed.collections[k]).toBeUndefined();
    expect(Object.keys(seed.collections).some((k) => k.includes(':'))).toBe(false);
  });

  it('has exactly one super admin and no demo accounts', () => {
    expect(seed.collections.users).toHaveLength(1);
    expect(seed.collections.users[0]).toMatchObject({
      role: 'super_admin',
      email: 'owner@example.com',
    });
    expect(seed.studentIds).toEqual([]);
    expect(Object.keys(seed.documents).sort()).toEqual([
      'aiSettings',
      'permissionMatrix',
      'systemConfig',
    ]);
  });
});
