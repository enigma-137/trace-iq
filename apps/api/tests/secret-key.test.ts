import { describe, expect, it } from 'vitest';
import { DEV_SECRET_ENCRYPTION_KEY, resolveSecretEncryptionKey } from '../src/config/secret-key';

describe('resolveSecretEncryptionKey', () => {
  const production = { NODE_ENV: 'production' };

  it('uses the configured key exactly as it was given', () => {
    expect(resolveSecretEncryptionKey({ ...production, TRACEIQ_SECRET_ENCRYPTION_KEY: 'private ' })).toBe('private ');
  });

  it.each([
    ['missing', {}],
    ['blank', { TRACEIQ_SECRET_ENCRYPTION_KEY: '  ' }],
    ['the public default', { TRACEIQ_SECRET_ENCRYPTION_KEY: DEV_SECRET_ENCRYPTION_KEY }],
    ['missing, with other secrets set', { TRACEIQ_WRITE_KEY: 'w', SUPABASE_SERVICE_ROLE_KEY: 's' }],
    ['missing in local mode', { AUTH_MODE: 'local' }]
  ])('refuses to start in production when the key is %s', (_name, env) => {
    expect(() => resolveSecretEncryptionKey({ ...production, ...env })).toThrow(/TRACEIQ_SECRET_ENCRYPTION_KEY/);
  });

  it('requires a key on Cloud whatever NODE_ENV says', () => {
    expect(() => resolveSecretEncryptionKey({ TRACEIQ_DEPLOYMENT_MODE: 'cloud' })).toThrow(/TRACEIQ_SECRET_ENCRYPTION_KEY/);
  });

  it('accepts the development value in local mode and falls back to it in development', () => {
    const local = { ...production, AUTH_MODE: 'local', TRACEIQ_SECRET_ENCRYPTION_KEY: DEV_SECRET_ENCRYPTION_KEY };
    expect(resolveSecretEncryptionKey(local)).toBe(DEV_SECRET_ENCRYPTION_KEY);
    expect(resolveSecretEncryptionKey({ SUPABASE_SERVICE_ROLE_KEY: 's' })).toBe(DEV_SECRET_ENCRYPTION_KEY);
  });
});
