import { describe, expect, it } from 'vitest';
import { eventUsageNotice, paymentNotice } from '../src/lib/billing-notices';

const now = Date.parse('2026-12-12T12:00:00Z');
const usage = (used: number, plan = 'free') => eventUsageNotice({ used, limit: 50_000 }, plan, now);

describe('event usage notice', () => {
  it('is hidden below 75%, yellow from 75% and red from 95%', () => {
    expect(eventUsageNotice(null, 'self_hosted', now)).toBeNull();
    expect(usage(37_499)).toBeNull();
    expect(usage(37_500)).toMatchObject({ tone: 'warning', title: 'You’ve used 75% of your monthly events.' });
    expect(usage(47_499)?.tone).toBe('warning');
    expect(usage(47_500)).toMatchObject({ tone: 'critical', title: 'You’ve used 95% of your monthly events.' });
  });

  it('says when the limit is reached and when events stop being recorded', () => {
    expect(usage(50_000)?.title).toBe('You’ve reached your monthly event limit.');
    expect(usage(50_000)?.message).toContain('stop being recorded at 105%');
    expect(usage(52_500)?.message).toContain('no longer being recorded');
  });

  it('offers an upgrade only on Free and gives the reset date, including over new year', () => {
    expect(usage(40_000)?.message).toContain('Upgrade to Pro');
    expect(usage(40_000)?.message).toContain('Jan 1');
    expect(usage(40_000, 'pro')?.message).not.toContain('Upgrade');
  });
});

describe('overdue payment notice', () => {
  it('is hidden when nothing is overdue', () => {
    expect(paymentNotice(null, now)).toBeNull();
  });

  it('gives the amount and the date Pro ends', () => {
    const notice = paymentNotice({ amount: '9.000000', currency: 'USD', gracePeriodEndsAt: '2026-12-18T12:00:00Z' }, now);
    expect(notice?.tone).toBe('critical');
    expect(notice?.message).toBe('We couldn’t collect your Pro payment of $9. Update your payment method by Dec 18 to keep Pro.');
  });

  it('says the organization is on Free limits after the grace period', () => {
    const notice = paymentNotice({ amount: null, currency: null, gracePeriodEndsAt: '2026-12-10T12:00:00Z' }, now);
    expect(notice?.message).toBe('We couldn’t collect your Pro payment. Your organization is on Free plan limits until you update your payment method.');
  });
});
