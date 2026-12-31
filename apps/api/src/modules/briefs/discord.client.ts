import { Injectable, Logger } from '@nestjs/common';
import { DISCORD_MAX_LENGTH } from './briefs.util';

export interface DiscordSendResult {
  ok: boolean;
  status: number;
  description?: string;
  // The webhook can never work again (webhook or channel deleted, token revoked).
  permanent: boolean;
}

export interface DiscordInstall {
  webhookUrl: string;
  channelId: string;
  /** The name the person gave the webhook on Discord. Discord does not return the channel's name. */
  webhookName: string;
}

const OAUTH_AUTHORIZE = 'https://discord.com/oauth2/authorize';
const OAUTH_TOKEN = 'https://discord.com/api/oauth2/token';
const TIMEOUT_MS = 10_000;
const DEFAULT_REDIRECT = 'https://api.traceiq.run/v1/integrations/discord/callback';
/**
 * Shown beside every message. A webhook has its own avatar and does not use the app's icon,
 * so without this Discord shows its default one.
 */
const AVATAR_URL = 'https://traceiq.run/brand/logo-white.png';
/** Message flag: don't unfurl links into preview cards. */
const SUPPRESS_EMBEDS = 1 << 2;

/** Discord webhooks only ever live on these hosts. Anything else is refused. */
export function isDiscordWebhookUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      (url.host === 'discord.com' || url.host === 'discordapp.com') &&
      /^\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+$/.test(url.pathname)
    );
  } catch {
    return false;
  }
}

/** Thin wrapper over Discord's OAuth and webhook APIs. Configured by DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET. */
@Injectable()
export class DiscordClient {
  private readonly logger = new Logger(DiscordClient.name);

  private get clientId(): string {
    return (process.env.DISCORD_CLIENT_ID ?? '').trim();
  }

  private get clientSecret(): string {
    return (process.env.DISCORD_CLIENT_SECRET ?? '').trim();
  }

  get redirectUri(): string {
    return (process.env.DISCORD_REDIRECT_URL ?? '').trim() || DEFAULT_REDIRECT;
  }

  get isConfigured(): boolean {
    return Boolean(this.clientId && this.clientSecret);
  }

  /** The "Add to Discord" URL. `state` is our one-time code, returned to the callback unchanged. */
  authorizeUrl(state: string): string {
    const params = new URLSearchParams({
      client_id: this.clientId,
      response_type: 'code',
      scope: 'webhook.incoming',
      redirect_uri: this.redirectUri,
      state
    });
    return `${OAUTH_AUTHORIZE}?${params.toString()}`;
  }

  /** Trades the one-time `code` Discord sent to the callback for the channel's webhook URL. */
  async exchangeCode(code: string): Promise<{ install: DiscordInstall } | { error: string }> {
    try {
      const response = await fetch(OAUTH_TOKEN, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: this.clientId,
          client_secret: this.clientSecret,
          grant_type: 'authorization_code',
          code,
          redirect_uri: this.redirectUri
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: unknown;
        webhook?: { url?: unknown; channel_id?: unknown; name?: unknown };
      };
      const hook = body.webhook;
      if (!response.ok || !hook || !isDiscordWebhookUrl(hook.url) || typeof hook.channel_id !== 'string' || !hook.channel_id) {
        return { error: typeof body.error === 'string' ? body.error : 'invalid_response' };
      }
      const name = typeof hook.name === 'string' ? hook.name.trim() : '';
      return { install: { webhookUrl: hook.url, channelId: hook.channel_id, webhookName: name || 'Discord' } };
    } catch (error) {
      // Never log the request: it carries the client secret and the code.
      this.logger.warn(`Discord code exchange failed: ${error instanceof Error ? error.message : 'network error'}`);
      return { error: 'network_error' };
    }
  }

  async sendMessage(webhookUrl: string, text: string): Promise<DiscordSendResult> {
    if (!isDiscordWebhookUrl(webhookUrl)) {
      return { ok: false, status: 0, description: 'Not a Discord webhook URL.', permanent: true };
    }
    try {
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // An empty `parse` list means nothing in the text can ping @everyone, a role or a person.
        body: JSON.stringify({
          content: text.slice(0, DISCORD_MAX_LENGTH),
          avatar_url: AVATAR_URL,
          allowed_mentions: { parse: [] },
          flags: SUPPRESS_EMBEDS
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      if (response.ok) return { ok: true, status: response.status, permanent: false };
      const body = (await response.json().catch(() => null)) as { message?: unknown } | null;
      const description = (typeof body?.message === 'string' ? body.message.slice(0, 200) : '') || `Discord returned ${response.status}.`;
      // 401/403/404 (bad token, no access, unknown webhook) never recover; 429 and 5xx do.
      const permanent = response.status === 401 || response.status === 403 || response.status === 404;
      return { ok: false, status: response.status, description, permanent };
    } catch (error) {
      // Never log the URL: it is the secret.
      this.logger.warn(`Discord post failed: ${error instanceof Error ? error.message : 'network error'}`);
      return { ok: false, status: 0, description: 'Could not reach Discord.', permanent: false };
    }
  }
}
