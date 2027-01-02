/** What a delivery row reads as: "Webhook", "Slack · #alerts", "Telegram · Emmanuel", "Discord · TraceIQ (channel …4321)", or the email address. */
export function deliveryLabel(delivery: { channel: string; recipient: string | null }): string {
  if (delivery.channel === 'webhook') return 'Webhook';
  if (delivery.channel === 'slack') return delivery.recipient ? `Slack · ${delivery.recipient}` : 'Slack';
  if (delivery.channel === 'telegram') return delivery.recipient ? `Telegram · ${delivery.recipient}` : 'Telegram';
  if (delivery.channel === 'discord') return delivery.recipient ? `Discord · ${delivery.recipient}` : 'Discord';
  if (delivery.channel === 'whatsapp') return delivery.recipient ? `WhatsApp · ${delivery.recipient}` : 'WhatsApp';
  // A chat that was disconnected before the alert fired, so its service is unknown.
  if (delivery.channel === 'chat') return delivery.recipient ?? 'Chat';
  return delivery.recipient ?? 'Email';
}

/** The word shown after a delivery's label. Skipped means a paused channel, not a failure. */
export function deliveryOutcome(status: string): 'sent' | 'skipped' | 'failed' {
  return status === 'sent' ? 'sent' : status === 'skipped' ? 'skipped' : 'failed';
}
