'use client';

import { FC, useState } from 'react';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { StatusPill } from '@postmill-ai/frontend/components/ui/data-table';

interface DiscoveredPage {
  id: string;
  name: string;
  category: string | null;
  tasks: string[];
  canRead: boolean;
  canPublish: boolean;
  canAnalyze: boolean;
}

interface TokenVerificationResult {
  valid: boolean;
  tokenKind: 'USER' | 'PAGE' | 'BOTH';
  identity: { id: string; name: string } | null;
  expiresAt: string | null;
  grantedScopes: string[];
  declinedScopes: string[];
  pages: DiscoveredPage[];
  capabilities: { canRead: boolean; canPublish: boolean; canAnalyze: boolean };
  warnings: string[];
  verifiedAt: string;
}

interface MetaManualTokenPanelProps {
  onConnected: () => Promise<unknown>;
}

const inputClass =
  'w-full rounded-[10px] border border-newTableBorder bg-newBgColorInner px-[12px] py-[8px] text-[13px] text-textColor outline-hidden focus:border-btnPrimary';

export const MetaManualTokenPanel: FC<MetaManualTokenPanelProps> = ({ onConnected }) => {
  const t = useT();
  const fetch = useFetch();
  const [expanded, setExpanded] = useState(false);
  const [userAccessToken, setUserAccessToken] = useState('');
  const [pageAccessToken, setPageAccessToken] = useState('');
  const [pageId, setPageId] = useState('');
  const [busy, setBusy] = useState<'verify' | 'connect' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [verification, setVerification] = useState<TokenVerificationResult | null>(null);

  const handleVerify = async () => {
    if (!userAccessToken.trim() && !pageAccessToken.trim()) return;
    setBusy('verify');
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch('/integrations/meta/token/verify', {
        method: 'POST',
        body: JSON.stringify({
          ...(userAccessToken.trim() ? { userAccessToken: userAccessToken.trim() } : {}),
          ...(pageAccessToken.trim() ? { pageAccessToken: pageAccessToken.trim() } : {}),
          ...(pageId.trim() ? { pageId: pageId.trim() } : {}),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof body?.message === 'string' ? body.message : t('meta_token_verify_failed', 'Token verification failed.'));
      }
      setVerification(body);
      if (!pageId.trim() && Array.isArray(body?.pages) && body.pages.length === 1) {
        setPageId(body.pages[0].id);
      }
    } catch (err) {
      setVerification(null);
      setError(err instanceof Error ? err.message : t('meta_token_verify_failed', 'Token verification failed.'));
    } finally {
      setBusy(null);
    }
  };

  const handleConnect = async (selectedPageId?: string) => {
    const targetPageId = (selectedPageId || pageId).trim();
    if (!pageAccessToken.trim() && (!userAccessToken.trim() || !targetPageId)) {
      setError(t('meta_token_select_page_required', 'Select a Facebook Page or provide a Page Access Token before connecting.'));
      return;
    }
    setBusy('connect');
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch('/integrations/meta/token/connect', {
        method: 'POST',
        body: JSON.stringify({
          ...(targetPageId ? { pageId: targetPageId } : {}),
          ...(pageAccessToken.trim() ? { pageAccessToken: pageAccessToken.trim() } : {}),
          ...(userAccessToken.trim() ? { userAccessToken: userAccessToken.trim() } : {}),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof body?.message === 'string' ? body.message : t('meta_token_connect_failed', 'Could not bind Facebook Page.'));
      }
      // Clear raw tokens from browser memory immediately after encrypted server persistence.
      setUserAccessToken('');
      setPageAccessToken('');
      setVerification(null);
      setSuccess(
        t('meta_token_connected_page', 'Connected Facebook Page "{{name}}" (encrypted at rest).', {
          name: body?.page?.name || targetPageId || 'Facebook Page',
        }),
      );
      await onConnected();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('meta_token_connect_failed', 'Could not bind Facebook Page.'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[12px] flex flex-col gap-[10px]">
      <div className="flex flex-wrap items-center justify-between gap-[8px]">
        <div>
          <div className="text-[13px] font-[600] text-textColor">
            {t('meta_manual_token_title', 'Admin Manual Token Connection (Verified)')}
          </div>
          <div className="text-[11px] text-newTableText">
            {t(
              'meta_manual_token_desc',
              'Verify a Meta User Access Token or Page Access Token, inspect permissions and expiry, and bind an authorized Facebook Page.',
            )}
          </div>
        </div>
        <Button secondary type="button" onClick={() => setExpanded((prev) => !prev)}>
          {expanded ? t('close', 'Close') : t('meta_manual_token_open', 'Use Admin Token')}
        </Button>
      </div>

      {success && (
        <p role="status" className="rounded-[8px] border border-positive/40 bg-positive/10 px-[10px] py-[8px] text-[12px] text-positive">
          {success}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-[8px] border border-dangerText/40 bg-dangerText/10 px-[10px] py-[8px] text-[12px] text-dangerText">
          {error}
        </p>
      )}

      {expanded && (
        <div className="flex flex-col gap-[10px] pt-[4px]">
          <div className="grid grid-cols-1 gap-[10px] md:grid-cols-2">
            <label className="flex flex-col gap-[4px] text-[12px] font-[500]">
              {t('meta_user_access_token', 'User Access Token (optional)')}
              <input
                type="password"
                autoComplete="off"
                value={userAccessToken}
                onChange={(e) => setUserAccessToken(e.target.value)}
                placeholder="EAA..."
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-[4px] text-[12px] font-[500]">
              {t('meta_page_access_token', 'Page Access Token (optional)')}
              <input
                type="password"
                autoComplete="off"
                value={pageAccessToken}
                onChange={(e) => setPageAccessToken(e.target.value)}
                placeholder="EAA..."
                className={inputClass}
              />
            </label>
          </div>
          <label className="flex flex-col gap-[4px] text-[12px] font-[500]">
            {t('meta_test_page_id', 'Facebook Page ID (optional — auto-discovered from token)')}
            <input
              type="text"
              autoComplete="off"
              value={pageId}
              onChange={(e) => setPageId(e.target.value)}
              placeholder="e.g. 123456789012345"
              className={inputClass}
              maxLength={128}
            />
          </label>
          <div className="flex flex-wrap items-center justify-end gap-[8px]">
            <Button
              secondary
              type="button"
              loading={busy === 'verify'}
              disabled={busy !== null || (!userAccessToken.trim() && !pageAccessToken.trim())}
              onClick={() => void handleVerify()}
            >
              {t('meta_verify_tokens', 'Verify Token & Permissions')}
            </Button>
            <Button
              type="button"
              loading={busy === 'connect'}
              disabled={busy !== null || (!pageAccessToken.trim() && (!userAccessToken.trim() || !pageId.trim()))}
              onClick={() => void handleConnect()}
            >
              {t('meta_bind_page', 'Connect Facebook Page')}
            </Button>
          </div>

          {verification && (
            <div className="rounded-[10px] border border-newTableBorder bg-newBgColor p-[12px] flex flex-col gap-[8px] text-[12px]">
              <div className="flex flex-wrap items-center justify-between gap-[8px]">
                <span className="font-[600]">
                  {verification.identity?.name} ({verification.tokenKind})
                </span>
                <div className="flex flex-wrap gap-[6px]">
                  <StatusPill status="green" label={t('meta_cap_read', 'Read')} />
                  <StatusPill
                    status={verification.capabilities.canPublish ? 'green' : 'amber'}
                    label={t('meta_cap_publish', 'Publish')}
                  />
                  <StatusPill
                    status={verification.capabilities.canAnalyze ? 'green' : 'amber'}
                    label={t('meta_cap_analytics', 'Analytics')}
                  />
                </div>
              </div>
              {verification.expiresAt && (
                <div className="text-newTableText">
                  {t('meta_token_expires', 'Token expires: {{date}}', { date: verification.expiresAt })}
                </div>
              )}
              {verification.grantedScopes.length > 0 && (
                <div className="text-newTableText break-words">
                  {t('meta_granted_scopes', 'Scopes: {{scopes}}', {
                    scopes: verification.grantedScopes.join(', '),
                  })}
                </div>
              )}
              {verification.warnings.map((warning, idx) => (
                <p key={idx} className="text-amber-600 dark:text-amber-400">
                  {warning}
                </p>
              ))}
              {verification.pages.length > 0 && (
                <div className="flex flex-col gap-[6px]">
                  <div className="font-[600]">{t('meta_discovered_pages', 'Discovered Pages')}</div>
                  {verification.pages.map((page) => (
                    <div
                      key={page.id}
                      className="flex flex-wrap items-center justify-between gap-[8px] rounded-[8px] border border-newTableBorder bg-newBgColorInner px-[10px] py-[8px]"
                    >
                      <div>
                        <div className="font-[600]">{page.name}</div>
                        <div className="text-[11px] text-newTableText">
                          ID: {page.id}{page.category ? ` · ${page.category}` : ''}
                        </div>
                      </div>
                      <Button
                        secondary
                        type="button"
                        disabled={busy !== null}
                        onClick={() => {
                          setPageId(page.id);
                          void handleConnect(page.id);
                        }}
                      >
                        {t('meta_bind_this_page', 'Bind Page')}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
