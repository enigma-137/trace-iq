import { afterEach, describe, expect, it, vi } from 'vitest';
import { tools } from '../../../packages/mcp-server/src/tools';
import { validateArgs } from '../../../packages/mcp-server/src/validate';
import { AuthService, DashboardUser } from '../src/modules/auth/auth.service';
import { MCP_READ_SCOPES, MCP_WRITE_SCOPES } from '../src/modules/auth/scopes';
import { BriefsController } from '../src/modules/briefs/briefs.controller';

/** The MCP chat channel tools against the real BriefsController: same routes, same permissions. */
function setup(scopes: string[]) {
  const auth = new AuthService({} as never);
  vi.spyOn(auth, 'getDashboardUser').mockResolvedValue({ id: 'usr_1', authMethod: 'pat', scopes } as DashboardUser);
  const briefs = {
    getOverview: vi.fn().mockResolvedValue({ channels: [] }),
    createTelegramLink: vi.fn().mockResolvedValue({ url: 'https://t.me/bot?start=c' }),
    createSlackLink: vi.fn().mockResolvedValue({ url: 'https://slack.com/x' }),
    createDiscordLink: vi.fn().mockResolvedValue({ url: 'https://discord.com/x' }),
    updateChannel: vi.fn().mockResolvedValue({ id: 'brc_1' }),
    sendTest: vi.fn().mockResolvedValue({ sent: true })
  };
  const api = new BriefsController(auth, briefs as never);
  const base = '/v1/dashboard/briefs';
  const token = 'Bearer t';
  const routes: Record<string, (body: never, url: URL) => Promise<unknown>> = {
    [`GET ${base}`]: (_body, url) => api.overview(token, url.searchParams.get('projectId') ?? undefined),
    [`POST ${base}/telegram/link`]: (body) => api.link(body, token),
    [`POST ${base}/slack/link`]: (body) => api.slackLink(body, token),
    [`POST ${base}/discord/link`]: (body) => api.discordLink(body, token),
    [`PUT ${base}/channels/brc_1`]: (body) => api.update('brc_1', body, token),
    [`POST ${base}/channels/brc_1/test`]: () => api.test('brc_1', token)
  };
  vi.stubGlobal('fetch', vi.fn(async (input: URL | string, init?: RequestInit) => {
    const url = new URL(String(input));
    const route = routes[`${init?.method ?? 'GET'} ${url.pathname}`];
    if (!route) return new Response(JSON.stringify({ message: `No route ${url.pathname}` }), { status: 404 });
    try {
      return new Response(JSON.stringify(await route((init?.body ? JSON.parse(String(init.body)) : undefined) as never, url)));
    } catch (error) {
      return new Response(JSON.stringify({ message: (error as Error).message }), { status: 403 });
    }
  }));
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const tool = tools.find((candidate) => candidate.name === name)!;
    return tool.handler(validateArgs(tool.schema, args as never));
  };
  return { briefs, call };
}

afterEach(() => vi.unstubAllGlobals());

describe('MCP chat channel tools against BriefsController', () => {
  it('reach every endpoint with what a connected app is granted', async () => {
    const { briefs, call } = setup([...MCP_READ_SCOPES, ...MCP_WRITE_SCOPES]);
    await call('list_chat_channels', { projectId: 'proj_1' });
    for (const service of ['telegram', 'slack', 'discord']) await call('connect_chat_channel', { service, projectId: 'proj_1', timezone: 'Africa/Lagos' });
    await call('update_chat_channel', { channelId: 'brc_1', enabled: true });
    await call('send_brief_now', { channelId: 'brc_1' });

    const user = expect.objectContaining({ id: 'usr_1' });
    expect(briefs.getOverview).toHaveBeenCalledWith(user, 'proj_1');
    expect(briefs.createTelegramLink).toHaveBeenCalledWith(user, 'proj_1', 'Africa/Lagos');
    expect(briefs.createSlackLink).toHaveBeenCalledWith(user, 'proj_1', 'Africa/Lagos', undefined);
    expect(briefs.createDiscordLink).toHaveBeenCalledWith(user, 'proj_1', 'Africa/Lagos', undefined);
    expect(briefs.updateChannel).toHaveBeenCalledWith(user, 'brc_1', { enabled: true });
    expect(briefs.sendTest).toHaveBeenCalledWith(user, 'brc_1');
  });

  it('can read but not change anything with read access', async () => {
    const { briefs, call } = setup(MCP_READ_SCOPES);
    await expect(call('list_chat_channels')).resolves.toBeTruthy();
    await expect(call('connect_chat_channel', { service: 'slack' })).rejects.toThrow('analytics:write');
    await expect(call('update_chat_channel', { channelId: 'brc_1', enabled: true })).rejects.toThrow('analytics:write');
    await expect(call('send_brief_now', { channelId: 'brc_1' })).rejects.toThrow('analytics:write');
    expect(briefs.updateChannel).not.toHaveBeenCalled();
    expect(briefs.sendTest).not.toHaveBeenCalled();
  });
});
