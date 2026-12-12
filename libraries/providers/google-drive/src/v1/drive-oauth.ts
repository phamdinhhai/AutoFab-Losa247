import { createHash, randomBytes } from 'node:crypto';
import type { SafeFetchPort } from '@postmill-ai/provider-kernel';
import { parseUrl } from './parse-url';

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

interface WebClient {
  clientId: string;
  clientSecret: string;
  /** Trusted deployment setting. The HTTP server must never derive it from request headers. */
  redirectUri: string;
}

export class DriveOAuthError extends Error {
  constructor(readonly code: 'TOKEN_EXCHANGE_FAILED' | 'DRIVE_GRANT_REQUIRED',
              readonly status?: number) {
    super(code);
  }
}

export class DriveOAuth {
  constructor(private readonly fetch: SafeFetchPort, private readonly client: WebClient) {
    const redirect = parseUrl(client.redirectUri);
    if (!redirect || redirect.protocol !== 'https:' || redirect.username || redirect.password || redirect.hash) {
      throw new Error('Invalid Drive OAuth redirect configuration');
    }
  }

  /** Persist the state and verifier server-side, bound to the initiating session, before returning the URL. */
  start() {
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: this.client.clientId,
      redirect_uri: this.client.redirectUri,
      scope: DRIVE_FILE_SCOPE,
      response_type: 'code',
      access_type: 'offline',
      prompt: 'consent',
      state,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    }).toString();
    return { url: url.href, state, verifier };
  }

  /** The caller must atomically consume state and recheck organization permissions first. */
  async exchange(code: string, verifier: string) {
    const tokens = await this.#token({
      code,
      code_verifier: verifier,
      redirect_uri: this.client.redirectUri,
      grant_type: 'authorization_code',
    });
    if (!tokens.refreshToken || !tokens.scope?.split(/\s+/).includes(DRIVE_FILE_SCOPE)) {
      throw new DriveOAuthError('DRIVE_GRANT_REQUIRED');
    }
    return { ...tokens, refreshToken: tokens.refreshToken };
  }

  async refresh(refreshToken: string, signal?: AbortSignal) {
    const tokens = await this.#token({ refresh_token: refreshToken, grant_type: 'refresh_token' }, signal);
    if (tokens.scope && !tokens.scope.split(/\s+/).includes(DRIVE_FILE_SCOPE)) {
      throw new DriveOAuthError('DRIVE_GRANT_REQUIRED');
    }
    return { ...tokens, refreshToken: tokens.refreshToken ?? refreshToken };
  }

  async #token(fields: Record<string, string>, signal?: AbortSignal) {
    let response: Response;
    try {
      response = await this.fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        redirect: 'error', signal,
        body: new URLSearchParams({
          ...fields,
          client_id: this.client.clientId,
          client_secret: this.client.clientSecret,
        }),
      });
    } catch {
      throw new DriveOAuthError('TOKEN_EXCHANGE_FAILED');
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new DriveOAuthError('TOKEN_EXCHANGE_FAILED', response.status);
    }
    const body = await response.json().catch(() => null);
    if (typeof body?.access_token !== 'string' || !body.access_token ||
        typeof body.token_type !== 'string' || body.token_type.toLowerCase() !== 'bearer' ||
        !Number.isSafeInteger(body.expires_in) || body.expires_in <= 0) {
      throw new DriveOAuthError('TOKEN_EXCHANGE_FAILED', response.status);
    }
    return {
      accessToken: body.access_token as string,
      expiresIn: body.expires_in as number,
      refreshToken: typeof body.refresh_token === 'string' && body.refresh_token ? body.refresh_token : undefined,
      scope: typeof body.scope === 'string' ? body.scope : undefined,
    };
  }
}
