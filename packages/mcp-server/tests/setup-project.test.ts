import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SETUP_FRAMEWORKS, setupCommands, setupProject } from '../src/account-tools.js';
import { prompts } from '../src/prompts.js';
import { MCP_SCOPES } from '../src/scopes.js';
import { createServer } from '../src/server.js';
import { tools } from '../src/tools.js';

const KEY = 'trq_live_AbC-123_xyz';

function stubApi(projects: unknown, writeKeyResponse: unknown = { project: { id: 'proj_1', name: 'Web App', organizationId: 'org_1' }, writeKey: { prefix: KEY.slice(0, 16), value: KEY } }) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL | string, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      calls.push({ method, path: url.pathname, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (method === 'GET' && url.pathname === '/v1/dashboard/projects') return new Response(JSON.stringify(projects), { status: 200 });
      if (method === 'POST' && /^\/v1\/dashboard\/projects\/[^/]+\/write-keys$/.test(url.pathname)) {
        return new Response(JSON.stringify(writeKeyResponse), { status: 201 });
      }
      return new Response(JSON.stringify({ message: 'not found' }), { status: 404 });
    })
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('setupCommands', () => {
  it('builds a non-interactive setup command and a verify command', () => {
    const commands = setupCommands('proj_1', KEY, 'https://api.traceiq.run/');
    expect(commands.install).toBe(`npx -y traceiq-cli@latest setup --yes --skip-verify --project-id proj_1 --write-key ${KEY}`);
    expect(commands.verify).toBe('npx -y traceiq-cli@latest verify --probe --timeout 60');
  });

  it('passes a non-default API through to both commands', () => {
    const commands = setupCommands('proj_1', KEY, 'https://api.self-hosted.example');
    expect(commands.install).toContain('--api-url https://api.self-hosted.example');
    expect(commands.verify).toContain('--api-url https://api.self-hosted.example');
  });
});

describe('setup_project', () => {
  it('uses the only project, adds a write key and returns the command to run', async () => {
    const calls = stubApi({ projects: [{ id: 'proj_1', name: 'Web App', organizationName: 'Acme', role: 'owner' }] });

    const result = (await setupProject({}, 'https://traceiq.run', 'https://api.traceiq.run')) as Record<string, any>;

    expect(result.status).toBe('ready');
    expect(result.project).toEqual({ id: 'proj_1', name: 'Web App' });
    expect(result.writeKey).toBe(KEY);
    expect(result.run.command).toBe(`npx -y traceiq-cli@latest setup --yes --skip-verify --project-id proj_1 --write-key ${KEY}`);
    expect(result.verify.command).toContain('traceiq-cli@latest verify');
    expect(result.envVars).toEqual({
      nextjs: ['NEXT_PUBLIC_TRACEIQ_PROJECT_ID', 'NEXT_PUBLIC_TRACEIQ_WRITE_KEY', 'NEXT_PUBLIC_TRACEIQ_API_URL'],
      'vite-react': ['VITE_TRACEIQ_PROJECT_ID', 'VITE_TRACEIQ_WRITE_KEY', 'VITE_TRACEIQ_API_URL'],
      node: ['TRACEIQ_PROJECT_ID', 'TRACEIQ_WRITE_KEY', 'TRACEIQ_API_URL']
    });
    expect(result.dashboardUrl).toBe('https://traceiq.run/dashboard?projectId=proj_1&organizationId=org_1');
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual(['GET /v1/dashboard/projects', 'POST /v1/dashboard/projects/proj_1/write-keys']);
    expect(calls[1].body).toEqual({ name: 'MCP setup' });
  });

  it('goes straight to the named project and lists only its framework env vars', async () => {
    const calls = stubApi([]);
    const result = (await setupProject({ projectId: 'proj_1', framework: 'vite-react' }, 'https://traceiq.run', 'https://api.traceiq.run')) as Record<string, any>;
    expect(result.status).toBe('ready');
    expect(result.envVars).toEqual({ 'vite-react': [...SETUP_FRAMEWORKS['vite-react'].env] });
    expect(calls.map((call) => call.path)).toEqual(['/v1/dashboard/projects/proj_1/write-keys']);
  });

  it('asks to choose when there are several projects, without creating a key', async () => {
    const calls = stubApi({ projects: [{ id: 'proj_1', name: 'Web' }, { id: 'proj_2', name: 'API' }] });
    const result = (await setupProject({}, 'https://traceiq.run')) as Record<string, any>;
    expect(result.status).toBe('choose_project');
    expect(result.projects.map((project: { id: string }) => project.id)).toEqual(['proj_1', 'proj_2']);
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('links to the dashboard to create a project when there is none', async () => {
    const calls = stubApi({ projects: [] });
    const result = (await setupProject({}, 'https://traceiq.run')) as Record<string, any>;
    expect(result).toMatchObject({ status: 'no_project', createProjectUrl: 'https://traceiq.run/dashboard' });
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('fails clearly when the API returns no key', async () => {
    stubApi([], { project: { id: 'proj_1' } });
    await expect(setupProject({ projectId: 'proj_1' })).rejects.toThrow('did not return a write key');
  });

  it('needs only projects:read, which the server already asks for, and is not read-only', () => {
    const tool = tools.find((candidate) => candidate.name === 'setup_project')!;
    expect(tool.requiredScopes).toEqual(['projects:read']);
    expect(MCP_SCOPES).toContain('projects:read');
    expect(tool.annotations.readOnlyHint).toBe(false);
    expect(tool.annotations.destructiveHint).toBe(false);
  });

  it('asks the user before adding a key, over MCP', async () => {
    const calls = stubApi([]);
    const messages: string[] = [];
    const client = new Client({ name: 'test', version: '1.0.0' }, { capabilities: { elicitation: { form: {} } } });
    client.setRequestHandler(ElicitRequestSchema, async (request) => {
      messages.push(String(request.params.message));
      return { action: 'decline' };
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([createServer().connect(serverTransport), client.connect(clientTransport)]);

    const result = await client.callTool({ name: 'setup_project', arguments: { projectId: 'proj_1' } });

    expect(messages[0]).toContain('Add a write key to TraceIQ project "proj_1"');
    expect(JSON.stringify(result.content)).toContain('did not confirm setup_project');
    expect(calls).toHaveLength(0);
  });
});

describe('setup-traceiq prompt', () => {
  it('walks the assistant through setup_project and verification', () => {
    const prompt = prompts.find((candidate) => candidate.name === 'setup-traceiq')!;
    const text = prompt.render({});
    expect(text).toContain('setup_project');
    expect(text).toContain('verify');
    expect(prompt.render({ project: 'Web App' })).toContain('"Web App"');
  });
});
