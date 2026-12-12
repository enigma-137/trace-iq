import { formatUsd } from './pricing';

/** The event usage notice is yellow from the first percentage and red from the second. */
export const EVENT_USAGE_WARNING_PERCENT = 75;
export const EVENT_USAGE_CRITICAL_PERCENT = 95;
/** Mirrors CLOUD_BILLING_POLICY.eventIngestionStopPercentage in the API. */
const EVENT_INGESTION_STOP_PERCENT = 105;

export interface OverduePayment {
  amount: string | null;
  currency: string | null;
  /** When Pro access ends if the payment isn't made. */
  gracePeriodEndsAt: string | null;
}

export interface BillingNotice {
  id: 'payment' | 'usage';
  tone: 'critical' | 'warning';
  title: string;
  message: string;
}

const shortDate = (time: number, timeZone?: string) =>
  new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone }).format(new Date(time));

export function paymentNotice(payment: OverduePayment | null, now = Date.now()): BillingNotice | null {
  if (!payment) return null;
  const amount = Number(payment.amount ?? Number.NaN);
  const usd = !payment.currency || payment.currency.toUpperCase() === 'USD';
  const price = usd && amount > 0 ? ` of ${formatUsd(amount)}` : '';
  const graceEnd = payment.gracePeriodEndsAt ? Date.parse(payment.gracePeriodEndsAt) : Number.NaN;
  const consequence = !Number.isFinite(graceEnd)
    ? 'Update your payment method to keep Pro.'
    : graceEnd > now
      ? `Update your payment method by ${shortDate(graceEnd)} to keep Pro.`
      : 'Your organization is on Free plan limits until you update your payment method.';
  return {
    id: 'payment',
    tone: 'critical',
    title: 'Your payment is overdue.',
    message: `We couldn’t collect your Pro payment${price}. ${consequence}`
  };
}

export function eventUsageNotice(
  usage: { used: number; limit: number } | null,
  plan: string | null,
  now = Date.now()
): BillingNotice | null {
  if (!usage || usage.limit <= 0) return null;
  const percent = usage.used / usage.limit * 100;
  if (percent < EVENT_USAGE_WARNING_PERCENT) return null;

  const today = new Date(now);
  // Usage is counted per calendar month.
  const resets = shortDate(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1), 'UTC');
  const count = `${usage.used.toLocaleString('en-US')} of ${usage.limit.toLocaleString('en-US')} events used.`;
  const stop = percent >= EVENT_INGESTION_STOP_PERCENT
    ? 'New events are no longer being recorded.'
    : `New events stop being recorded at ${EVENT_INGESTION_STOP_PERCENT}%.`;
  const next = plan === 'free'
    ? `Upgrade to Pro for a higher limit, or wait for the reset on ${resets}.`
    : `Usage resets on ${resets}.`;
  return {
    id: 'usage',
    tone: percent >= EVENT_USAGE_CRITICAL_PERCENT ? 'critical' : 'warning',
    title: percent >= 100
      ? 'You’ve reached your monthly event limit.'
      : `You’ve used ${Math.floor(percent)}% of your monthly events.`,
    message: `${count} ${stop} ${next}`
  };
}
