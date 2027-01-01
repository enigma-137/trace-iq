'use client';

import { useState } from 'react';
import type { AccessToken } from '@/lib/ai-apps';
import { PersonalAccessTokensPanel } from '../PersonalAccessTokensPanel';
import { AiAppsPanel } from './AiAppsPanel';

/** Settings → AI access. The token list is loaded once and also decides which apps are connected. */
export function AiAccess() {
  const [tokens, setTokens] = useState<AccessToken[] | null | 'error'>(null);
  return (
    <div className="grid gap-10">
      <AiAppsPanel tokens={tokens} />
      <PersonalAccessTokensPanel onTokens={setTokens} />
    </div>
  );
}
