// Reads what Meta posts to the WhatsApp webhook. Pure: no database, no network.

export interface WhatsAppInbound {
  id: string;
  /** Where to reply, and what a connected chat is stored under. */
  address: string;
  /** Every way this person may already be stored: their WhatsApp user id and phone number. */
  addresses: string[];
  name: string | null;
  text: string;
}

export interface WhatsAppFailure {
  addresses: string[];
  code: number;
}

type Json = Record<string, unknown>;
const object = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {});
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.map(object) : []);
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
const present = (values: Array<string | null>): string[] => values.filter((value): value is string => value !== null);

/**
 * Text messages people sent us and messages that failed after Meta accepted them, for one of our
 * numbers only. People with a WhatsApp username may have no phone number in the payload, so
 * the user id comes first and the number is the fallback.
 */
export function readWhatsAppWebhook(payload: unknown, phoneNumberId: string): { messages: WhatsAppInbound[]; failures: WhatsAppFailure[] } {
  const messages: WhatsAppInbound[] = [];
  const failures: WhatsAppFailure[] = [];
  for (const entry of list(object(payload).entry)) {
    for (const change of list(entry.changes)) {
      const value = object(change.value);
      if (change.field !== 'messages' || object(value.metadata).phone_number_id !== phoneNumberId) continue;
      const contacts = list(value.contacts);

      for (const message of list(value.messages)) {
        const id = text(message.id);
        const body = text(object(message.text).body);
        const addresses = present([text(message.from_user_id), text(message.from)]);
        // Only one-to-one text: a group's replies must never connect or pause someone's chat.
        if (!id || !body || addresses.length === 0 || message.type !== 'text' || message.group_id) continue;
        const contact = contacts.find((item) => addresses.includes(String(item.user_id)) || addresses.includes(String(item.wa_id)));
        messages.push({ id, address: addresses[0], addresses, name: text(object(contact?.profile).name), text: body });
      }

      for (const status of list(value.statuses)) {
        if (status.status !== 'failed') continue;
        const addresses = present([text(status.recipient_user_id), text(status.recipient_id)]);
        const code = list(status.errors)[0]?.code;
        if (addresses.length > 0) failures.push({ addresses, code: typeof code === 'number' ? code : 0 });
      }
    }
  }
  return { messages, failures };
}

/** "Emmanuel (…5678)": enough to tell two people apart without showing a whole phone number. */
export function whatsAppChatName(message: WhatsAppInbound): string {
  const phone = message.addresses.find((address) => /^\d+$/.test(address));
  const tail = phone ? `…${phone.slice(-4)}` : null;
  const name = message.name ? Array.from(message.name).slice(0, 60).join('') : null;
  return name && tail ? `${name} (${tail})` : name ?? (tail ? `WhatsApp ${tail}` : 'WhatsApp chat');
}
