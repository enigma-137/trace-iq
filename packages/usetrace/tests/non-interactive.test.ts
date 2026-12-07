import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// Any prompt during `setup --yes` is a bug: an agent's shell would hang on it.
vi.mock('../src/terminal/ui.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/terminal/ui.js')>();
  const refuse = (name: string) => async () => {
    throw new Error(`${name} was called during setup --yes`);
  };
  return {
    ...actual,
    selectPrompt: vi.fn(refuse('selectPrompt')),
    multiSelectPrompt: vi.fn(refuse('multiSelectPrompt')),
    textPrompt: vi.fn(refuse('textPrompt')),
    secretPrompt: vi.fn(refuse('secretPrompt'))
  };
});

const { runCli, parseCliArgs } = await import('../src/cli.js');
const ui = await import('../src/terminal/ui.js');

describe('parseCliArgs', () => {
  it.each(['--yes', '-y', '--non-interactive'])('reads %s as yes', (flag) => {
    expect(parseCliArgs(['setup', flag]).yes).toBe(true);
  });

  it('leaves yes unset by default', () => {
    expect(parseCliArgs(['setup']).yes).toBeUndefined();
  });
});

describe('setup --yes', () => {
  let dir: string;
  let cwd: string;
  let output: string[];
  const tty = { stdin: process.stdin.isTTY, stdout: process.stdout.isTTY };

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'traceiq-yes-'));
    await fs.writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'agent-app', dependencies: { next: '15.0.0', react: '19.0.0', 'react-dom': '19.0.0' } })
    );
    await fs.mkdir(path.join(dir, 'app'));
    await fs.writeFile(
      path.join(dir, 'app', 'layout.tsx'),
      'export default function RootLayout({ children }: { children: React.ReactNode }) {\n  return <html><body>{children}</body></html>;\n}\n'
    );
    cwd = process.cwd();
    process.chdir(dir);
    // Agent shells (Cursor, some Claude Code setups) can run commands in a pseudo-terminal.
    Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
    vi.stubEnv('TRACEIQ_CONFIG_DIR', path.join(dir, '.traceiq'));
    output = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => void output.push(args.join(' ')));
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    process.exitCode = undefined;
  });

  afterEach(async () => {
    process.chdir(cwd);
    Object.defineProperty(process.stdin, 'isTTY', { value: tty.stdin, configurable: true });
    Object.defineProperty(process.stdout, 'isTTY', { value: tty.stdout, configurable: true });
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    process.exitCode = undefined;
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('configures a Next.js app from the flags without prompting, even in a terminal', async () => {
    await runCli([
      'setup',
      '--yes',
      '--dry-run',
      '--skip-verify',
      '--project-id',
      'proj_agent',
      '--write-key',
      'trq_live_agent_key'
    ]);

    expect(ui.selectPrompt).not.toHaveBeenCalled();
    expect(ui.multiSelectPrompt).not.toHaveBeenCalled();
    expect(ui.textPrompt).not.toHaveBeenCalled();
    expect(process.exitCode ?? 0).toBe(0);
    const text = output.join('\n');
    expect(text).toContain('Next.js');
    expect(text).toContain('NEXT_PUBLIC_TRACEIQ_WRITE_KEY');
    expect(text).toContain('proj_agent');
  });

  it('stops with an error instead of asking when no keys are given', async () => {
    await runCli(['setup', '--yes', '--dry-run', '--skip-verify']);

    expect(ui.selectPrompt).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
    expect(output.join('\n')).not.toContain('Configuring TraceIQ');
  });
});
