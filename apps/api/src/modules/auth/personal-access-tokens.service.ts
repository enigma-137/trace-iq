import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DatabaseService } from '../../database/database.service';
import { DashboardUser } from './auth.service';
import { ALLOWED_SCOPE_SET } from './scopes';

const DEFAULT_SCOPES = ['projects:read', 'flags:read'];

export interface CreatePersonalAccessTokenRequest {
  name?: string;
  scopes?: unknown;
  expiresAt?: string | null;
}

@Injectable()
export class PersonalAccessTokensService {
  constructor(private readonly database: DatabaseService) {}

  async list(user: DashboardUser) {
    const result = await this.database.query(
      `
        SELECT t.id, t.name, t.token_prefix AS "tokenPrefix", t.scopes, t.created_at AS "createdAt",
          t.last_used_at AS "lastUsedAt", t.expires_at AS "expiresAt", t.revoked_at AS "revokedAt",
          t.oauth_client_id AS "oauthClientId", c.redirect_uris AS "oauthRedirectUris"
        FROM personal_access_tokens t
        LEFT JOIN oauth_clients c ON c.id = t.oauth_client_id
        WHERE t.user_id = $1
        ORDER BY t.created_at DESC
      `,
      [user.id]
    );

    return { tokens: result.rows };
  }

  async create(user: DashboardUser, body: CreatePersonalAccessTokenRequest) {
    return this.issue(user.id, {
      name: this.cleanName(body.name),
      scopes: this.cleanScopes(body.scopes),
      expiresAt: this.cleanExpiresAt(body.expiresAt)
    });
  }

  /**
   * Mints a token for a user. Used by the token form and by OAuth, whose access tokens
   * are ordinary personal access tokens so they show up (and can be revoked) in Settings.
   */
  async issue(
    userId: string,
    options: { name: string; scopes: string[]; expiresAt: string | null; oauthClientId?: string | null }
  ) {
    const { name, scopes, expiresAt } = options;
    const value = `tiq_pat_${randomBytes(32).toString('base64url')}`;
    const tokenHash = createHash('sha256').update(value).digest('hex');
    const id = `pat_${randomUUID()}`;

    await this.database.query(
      `
        INSERT INTO personal_access_tokens (id, user_id, name, token_prefix, token_hash, scopes, expires_at, oauth_client_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `,
      [id, userId, name, value.slice(0, 16), tokenHash, scopes, expiresAt, options.oauthClientId ?? null]
    );

    return {
      id,
      name,
      tokenPrefix: value.slice(0, 16),
      scopes,
      expiresAt,
      token: value
    };
  }

  async revoke(user: DashboardUser, id: string) {
    const result = await this.database.query(
      `
        UPDATE personal_access_tokens
        SET revoked_at = now()
        WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
      `,
      [id, user.id]
    );

    if (result.rowCount === 0) {
      throw new NotFoundException('Personal access token not found.');
    }

    return { revoked: true };
  }

  private cleanName(value: unknown): string {
    const name = typeof value === 'string' && value.trim() ? value.trim() : 'MCP token';

    if (name.length > 80) {
      throw new BadRequestException('Token name must be 80 characters or fewer.');
    }

    return name;
  }

  private cleanScopes(value: unknown): string[] {
    if (value === undefined) {
      return DEFAULT_SCOPES;
    }

    if (!Array.isArray(value)) {
      throw new BadRequestException('scopes must be an array of strings.');
    }

    const scopes = [...new Set(value.map((scope) => (typeof scope === 'string' ? scope.trim() : '')))].filter(Boolean);

    if (scopes.length === 0) {
      throw new BadRequestException('At least one scope is required.');
    }

    const invalid = scopes.find((scope) => !ALLOWED_SCOPE_SET.has(scope));
    if (invalid) {
      throw new BadRequestException(`Unsupported scope "${invalid}".`);
    }

    return scopes;
  }

  private cleanExpiresAt(value: unknown): string | null {
    if (value === undefined || value === null || value === '') {
      return null;
    }

    if (typeof value !== 'string') {
      throw new BadRequestException('expiresAt must be an ISO timestamp.');
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException('expiresAt must be an ISO timestamp.');
    }

    return date.toISOString();
  }
}
