import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readCliLogin, resolveStdioCredentials } from '../src/client.js';

const login = { token: 'tiq_pat_cli', projectId: 'proj_cli', apiUrl: 'https://api.example.test', dashboardUrl: 'https://app.example.test' };

describe('stdio credentials', () => {
  it('uses TRACEIQ_API_KEY over the CLI login, and ignores the login entirely', () => {
    const resolved = resolveStdioCredentials({ TRACEIQ_API_KEY: 'tiq_pat_env' }, login);
    expect(resolved).toEqual({
      apiKey: 'tiq_pat_env',
      apiUrl: 'http://localhost:4000',
      dashboardUrl: 'http://localhost:3000',
      defaultProjectId: undefined,
      source: 'env'
    });
  });

  it('falls back to the CLI login, with its API, dashboard and project', () => {
    expect(resolveStdioCredentials({}, login)).toEqual({
      apiKey: 'tiq_pat_cli',
      apiUrl: 'https://api.example.test',
      dashboardUrl: 'https://app.example.test',
      defaultProjectId: 'proj_cli',
      source: 'cli-login'
    });
  });

  it('defaults a CLI login to the hosted API, which the CLI does not save', () => {
    const resolved = resolveStdioCredentials({}, { token: 'tiq_pat_cli' });
    expect(resolved.apiUrl).toBe('https://api.traceiq.run');
    expect(resolved.dashboardUrl).toBe('https://traceiq.run');
  });

  it('lets environment variables override the login', () => {
    const resolved = resolveStdioCredentials({ TRACEIQ_API_URL: 'http://localhost:4000/', TRACEIQ_PROJECT_ID: 'proj_env' }, login);
    expect(resolved).toMatchObject({ apiKey: 'tiq_pat_cli', apiUrl: 'http://localhost:4000', defaultProjectId: 'proj_env', source: 'cli-login' });
  });

  it('reports no credentials when there is neither', () => {
    expect(resolveStdioCredentials({}, {})).toMatchObject({ apiKey: undefined, source: 'none' });
  });

  it('reads the login from TRACEIQ_CONFIG_DIR, and copes with a missing or broken file', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'traceiq-config-'));
    expect(readCliLogin({ TRACEIQ_CONFIG_DIR: dir })).toEqual({});
    writeFileSync(path.join(dir, 'config.json'), 'not json');
    expect(readCliLogin({ TRACEIQ_CONFIG_DIR: dir })).toEqual({});
    writeFileSync(path.join(dir, 'config.json'), JSON.stringify(login));
    expect(readCliLogin({ TRACEIQ_CONFIG_DIR: dir })).toEqual(login);
  });
});
