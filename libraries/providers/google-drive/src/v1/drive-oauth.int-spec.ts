import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { DRIVE_FILE_SCOPE, DriveOAuth } from './drive-oauth';

const client = {
  clientId: 'fixture-client',
  clientSecret: 'fixture-secret',
  redirectUri: 'https://studio.example/api/storage/drive/callback',
};
const tokens = { access_token: 'short-lived', expires_in: 3600, token_type: 'Bearer' };

describe('Drive OAuth web protocol', () => {
  it('requests a fresh PKCE challenge, offline access and the narrow file scope', () => {
    const oauth = new DriveOAuth(vi.fn(), client);
    const first = oauth.start();
    const url = new URL(first.url);
    expect(first.state).not.toBe(oauth.start().state);
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('state')).toBe(first.state);
    expect(url.searchParams.get('scope')).toBe(DRIVE_FILE_SCOPE);
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('code_challenge')).toBe(createHash('sha256').update(first.verifier).digest('base64url'));
    expect(first.url).not.toContain(client.clientSecret);
    expect(first.url).not.toContain(first.verifier);
  });

  it('exchanges a code only for a usable offline Drive grant', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({
      ...tokens, scope: DRIVE_FILE_SCOPE, refresh_token: 'offline-grant',
    })).mockResolvedValueOnce(Response.json({ ...tokens, scope: DRIVE_FILE_SCOPE }));
    const oauth = new DriveOAuth(fetch, client);
    await expect(oauth.exchange('authorization-code', 'verifier')).resolves.toMatchObject({
      refreshToken: 'offline-grant',
    });
    const [url, request] = fetch.mock.calls[0];
    expect(url).toBe('https://oauth2.googleapis.com/token');
    expect(request.redirect).toBe('error');
    expect(request.body.get('redirect_uri')).toBe(client.redirectUri);
    expect(request.body.get('code_verifier')).toBe('verifier');
    await expect(oauth.exchange('authorization-code', 'verifier')).rejects.toMatchObject({
      code: 'DRIVE_GRANT_REQUIRED',
    });
  });

  it('keeps the grant on a normal refresh and surfaces rotation when Google returns a new grant', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(tokens))
      .mockResolvedValueOnce(Response.json({ ...tokens, refresh_token: 'new-grant' }))
      .mockResolvedValueOnce(new Response('do not echo provider errors', { status: 400 }));
    const oauth = new DriveOAuth(fetch, client);
    await expect(oauth.refresh('old-grant')).resolves.toMatchObject({ refreshToken: 'old-grant' });
    await expect(oauth.refresh('old-grant')).resolves.toMatchObject({ refreshToken: 'new-grant' });
    await expect(oauth.refresh('new-grant')).rejects.toMatchObject({
      message: 'TOKEN_EXCHANGE_FAILED', status: 400,
    });
  });
});
