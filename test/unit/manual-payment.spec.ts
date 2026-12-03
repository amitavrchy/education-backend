import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../src/common/interfaces/authenticated-user.interface.js';
import { BillingService, type CheckoutInput } from '../../src/modules/billing/billing.service.js';

type Row = Record<string, unknown> & { id: string };
type Filter = Record<string, unknown[]>;

/** In-memory stand-in for RecordStoreService (collections of rows, AND-ed field filters). */
function fakeStore(seed: Record<string, Row[]>) {
  const db = new Map(Object.entries(seed).map(([k, v]) => [k, [...v]]));
  const rows = (c: string) => db.get(c) ?? db.set(c, []).get(c)!;
  const match = (r: Row, filters: Filter[] = []) =>
    filters.every((f) => Object.entries(f).every(([k, vals]) => vals.includes(r[k])));
  return {
    db,
    all: vi.fn(async ({ collection }: { collection: string }, filters?: Filter[]) =>
      rows(collection).filter((r) => match(r, filters)),
    ),
    find: vi.fn(
      async ({ collection }: { collection: string }, id: string) =>
        rows(collection).find((r) => r.id === id) ?? null,
    ),
    insert: vi.fn(async ({ collection }: { collection: string }, row: Row) => {
      rows(collection).push(row);
      return row;
    }),
    replace: vi.fn(async ({ collection }: { collection: string }, row: Row) => {
      const list = rows(collection);
      list.splice(
        list.findIndex((r) => r.id === row.id),
        1,
        row,
      );
      return row;
    }),
  };
}

const student = { id: 'u-s', role: 'student', permissions: [] } as unknown as AuthenticatedUser;
const admin = {
  id: 'u-a',
  role: 'super_admin',
  permissions: ['billing.manage'],
} as unknown as AuthenticatedUser;
const pro = {
  id: 'plan-pro',
  code: 'pro',
  name: { bn: 'প্রো', en: 'Pro' },
  priceMonthly: 299,
  priceYearly: 2990,
  trialDays: 7,
  active: true,
};

function setup(methods: unknown[]) {
  const store = fakeStore({
    users: [
      { id: 'u-s', name: 'Rafi', role: 'student', planCode: 'free' },
      { id: 'u-a', name: 'Admin', role: 'super_admin' },
    ],
    plans: [pro as unknown as Row],
  });
  const notifications = { push: vi.fn(async () => undefined) };
  const documents = { find: vi.fn(async () => ({ id: 'payment', methods })) };
  const svc = new BillingService(
    store as never,
    {} as never,
    notifications as never,
    { record: vi.fn(async () => undefined) } as never,
    documents as never,
    { payment: { provider: 'manual' } } as never,
  );
  return { svc, store, notifications };
}

const bkash = { method: 'bkash', number: '01700000000', accountType: 'personal', enabled: true };
const pay: CheckoutInput = {
  planCode: 'pro',
  cycle: 'monthly',
  method: 'bkash',
  account: '01811223344',
  transactionId: 'abc123xyz9',
};

describe('manual wallet payment (PAYMENT_PROVIDER=manual)', () => {
  it('submit → admin approves → the plan is active', async () => {
    const { svc, store, notifications } = setup([bkash]);
    const p = await svc.checkout(student, pay);
    expect(p).toMatchObject({
      status: 'pending',
      verification: 'awaiting',
      amount: 299,
      transactionId: 'ABC123XYZ9',
      senderNumber: '01811223344',
    });
    expect(notifications.push).toHaveBeenCalledWith(
      ['u-a'],
      expect.objectContaining({ title: 'নতুন পেমেন্ট যাচাই করুন' }),
    );
    // The same TrxID can't be used twice, and one payment waits at a time.
    await expect(svc.checkout(student, pay)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'TRANSACTION_ID_USED' }),
    });

    const done = await svc.verifyPayment(admin, p.id, true, '');
    expect(done).toMatchObject({ status: 'success', verification: 'approved' });
    expect(store.db.get('users')!.find((u) => u.id === 'u-s')!.planCode).toBe('pro');
    expect(store.db.get('subscriptions')![0]).toMatchObject({
      planCode: 'pro',
      status: 'active',
      amount: 299,
    });
  });

  it('refuses a method the admin has not set up', async () => {
    const { svc } = setup([]);
    await expect(svc.checkout(student, pay)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'PAYMENT_METHOD_UNAVAILABLE' }),
    });
  });

  it('starts a free trial without a payer account', async () => {
    const { svc, store } = setup([]);
    const p = await svc.checkout(student, {
      planCode: 'pro',
      cycle: 'monthly',
      method: 'bkash',
      account: '',
      startTrial: true,
    });
    expect(p).toMatchObject({ status: 'success', amount: 0 });
    expect(store.db.get('subscriptions')![0]).toMatchObject({ status: 'trialing' });
  });
});
