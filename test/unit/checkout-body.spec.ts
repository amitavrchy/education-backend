import { describe, expect, it } from 'vitest';
import { checkoutBody } from '../../src/modules/billing/billing.controller.js';

const base = { planCode: 'pro', cycle: 'monthly', method: 'bkash' } as const;

describe('checkout body', () => {
  it('starts a trial without a payer account', () => {
    expect(checkoutBody.safeParse({ ...base, account: '', startTrial: true }).success).toBe(true);
    expect(checkoutBody.safeParse({ ...base, startTrial: true }).success).toBe(true);
  });

  it('still needs the payer account for a payment', () => {
    const res = checkoutBody.safeParse({ ...base, account: '' });
    expect(res.success).toBe(false);
    expect(res.error?.issues[0]?.path).toEqual(['account']);
    expect(
      checkoutBody.safeParse({ ...base, account: '01711000001', transactionId: 'ABC123XYZ' })
        .success,
    ).toBe(true);
  });
});
