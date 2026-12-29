/** Published in this repository, so it protects nothing. Local development only. */
export const DEV_SECRET_ENCRYPTION_KEY = 'traceiq-default-dev-synthetic-secret-key-salt-32b';

/**
 * The key that encrypts stored secrets and integration tokens. In production (or on
 * TraceIQ Cloud) it must be set, and may be the public development value only in the
 * single-user local mode (`compose.local.yml`). Throws otherwise, so the API does not start.
 */
export function resolveSecretEncryptionKey(env: NodeJS.ProcessEnv = process.env): string {
  const key = (env.TRACEIQ_SECRET_ENCRYPTION_KEY ?? '').trim();
  const isLocalAuth = (env.AUTH_MODE ?? '').trim().toLowerCase() === 'local';
  const isProduction = env.NODE_ENV === 'production' || env.TRACEIQ_DEPLOYMENT_MODE === 'cloud';

  if (isProduction && (!key || (key === DEV_SECRET_ENCRYPTION_KEY && !isLocalAuth))) {
    throw new Error(
      'TRACEIQ_SECRET_ENCRYPTION_KEY must be set to a private value. ' +
        'If this installation already stores secrets, read "Secret encryption key" in docs/deployment.md first. ' +
        'Otherwise generate one with: openssl rand -hex 32'
    );
  }

  // Not trimmed: existing data was encrypted with the exact value.
  return key ? (env.TRACEIQ_SECRET_ENCRYPTION_KEY as string) : DEV_SECRET_ENCRYPTION_KEY;
}
