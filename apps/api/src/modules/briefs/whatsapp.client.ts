import { Injectable, Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface WhatsAppSendResult {
  ok: boolean;
  status: number;
  description?: string;
  /** This person can never be reached (not on WhatsApp). */
  permanent: boolean;
  /** Trying again in a minute cannot help, e.g. the monthly limit or a template that isn't approved. */
  final?: boolean;
}

const API = 'https://graph.facebook.com/v27.0';
const TIMEOUT_MS = 10_000;

/** Meta's code for a number that is not on WhatsApp, or can't receive business messages. */
export const WHATSAPP_UNDELIVERABLE = 131026;
/** Throughput, per-recipient and account rate limits, and Meta's own outages. These pass on their own. */
const TEMPORARY_CODES = new Set([1, 2, 4, 80007, 130429, 131000, 131016, 131048, 131056, 131057, 133004]);

const env = (name: string) => (process.env[name] ?? '').trim();
const digits = (value: string) => value.replace(/\D/g, '');

/** True when Meta signed exactly these bytes with our app secret (X-Hub-Signature-256). */
export function verifyWhatsAppSignature(secret: string, rawBody: Buffer | undefined, signature: string | undefined): boolean {
  if (!secret || !rawBody || !signature?.startsWith('sha256=')) return false;
  const received = Buffer.from(signature.slice('sha256='.length), 'hex');
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  return received.length === expected.length && timingSafeEqual(received, expected);
}

/** Thin wrapper over Meta's WhatsApp Cloud API. Setup is described in docs/integrations-whatsapp.md. */
@Injectable()
export class WhatsAppClient {
  private readonly logger = new Logger(WhatsAppClient.name);

  get phoneNumberId(): string {
    return env('WHATSAPP_PHONE_NUMBER_ID');
  }

  /** The number people message, digits only, as wa.me links need it. */
  get number(): string {
    return digits(env('WHATSAPP_NUMBER'));
  }

  get appSecret(): string {
    return env('WHATSAPP_APP_SECRET');
  }

  get isConfigured(): boolean {
    return Boolean(env('WHATSAPP_ACCESS_TOKEN') && this.phoneNumberId && this.number && this.appSecret);
  }

  /** Opens WhatsApp with a message to us already typed. */
  chatUrl(text: string): string {
    return `https://wa.me/${this.number}?text=${encodeURIComponent(text)}`;
  }

  /** A plain reply. WhatsApp only accepts these within 24 hours of the person's last message. */
  async sendText(to: string, text: string): Promise<WhatsAppSendResult> {
    return this.send(to, { type: 'text', text: { body: text, preview_url: false } });
  }

  /** An approved template, which can be sent at any time. `values` fill {{1}}, {{2}}, … in its body. */
  async sendTemplate(to: string, name: string, values: string[]): Promise<WhatsAppSendResult> {
    return this.send(to, {
      type: 'template',
      template: {
        name,
        language: { code: env('WHATSAPP_TEMPLATE_LANGUAGE') || 'en' },
        components: [{ type: 'body', parameters: values.map((text) => ({ type: 'text', text })) }]
      }
    });
  }

  private async send(to: string, message: Record<string, unknown>): Promise<WhatsAppSendResult> {
    if (!this.isConfigured) return { ok: false, status: 0, description: 'WhatsApp is not set up on this server.', permanent: false, final: true };
    // A phone number is digits only; anything else is a WhatsApp user id, which goes in its own field.
    const address = /^\d+$/.test(to) ? { to } : { recipient: to };
    try {
      const response = await fetch(`${API}/${encodeURIComponent(this.phoneNumberId)}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${env('WHATSAPP_ACCESS_TOKEN')}` },
        body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...address, ...message }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      if (response.ok) return { ok: true, status: response.status, permanent: false };

      const body = (await response.json().catch(() => null)) as { error?: { code?: unknown; message?: unknown } } | null;
      const code = typeof body?.error?.code === 'number' ? body.error.code : 0;
      if (code === WHATSAPP_UNDELIVERABLE) {
        return { ok: false, status: response.status, description: 'WhatsApp could not deliver to this number.', permanent: true };
      }
      if (response.status === 429 || response.status >= 500 || TEMPORARY_CODES.has(code)) {
        return { ok: false, status: response.status, description: 'WhatsApp is busy. TraceIQ will try again.', permanent: false };
      }
      // An expired token, an unapproved template or an unpaid account is ours to fix, not the
      // person's, so the channel stays on. The details are for whoever runs the server.
      this.logger.error(`WhatsApp refused a message: ${code} ${String(body?.error?.message ?? response.status).slice(0, 300)}`);
      return { ok: false, status: response.status, description: 'WhatsApp did not accept the message. The problem is on the TraceIQ server.', permanent: false, final: true };
    } catch (error) {
      this.logger.warn(`WhatsApp send failed: ${error instanceof Error ? error.message : 'network error'}`);
      return { ok: false, status: 0, description: 'Could not reach WhatsApp.', permanent: false };
    }
  }
}
