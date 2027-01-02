/** The chat services a project can connect for the daily brief and alerts. */
export type ChatKind = 'telegram' | 'slack' | 'discord' | 'whatsapp';

export const CHAT_SERVICE_NAMES: Record<ChatKind, string> = {
  telegram: 'Telegram',
  slack: 'Slack',
  discord: 'Discord',
  whatsapp: 'WhatsApp'
};
