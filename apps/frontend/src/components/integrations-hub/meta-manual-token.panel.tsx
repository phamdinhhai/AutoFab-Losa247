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
  tokenKind: 'USER' | 'PAGE' | 'BOTH' | 'SYSTEM_USER';
  metaTokenType?: string | null;
  isNeverExpiring?: boolean;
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
  defaultExpanded?: boolean;
}

const inputClass =
  'w-full rounded-[10px] border border-newTableBorder bg-newBgColorInner px-[12px] py-[8px] text-[13px] text-textColor outline-hidden focus:border-btnPrimary';

export const MetaManualTokenPanel: FC<MetaManualTokenPanelProps> = ({
  onConnected,
  defaultExpanded = true,
}) => {
  const t = useT();
  const fetch = useFetch();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [accessToken, setAccessToken] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [userAccessToken, setUserAccessToken] = useState('');
  const [pageAccessToken, setPageAccessToken] = useState('');
  const [pageId, setPageId] = useState('');
  const [busy, setBusy] = useState<'verify' | 'connect' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [verification, setVerification] = useState<TokenVerificationResult | null>(null);

  const hasAnyToken = Boolean(accessToken.trim() || userAccessToken.trim() || pageAccessToken.trim());

  const buildTokenPayload = (targetPageId?: string) => ({
    ...(accessToken.trim() && !userAccessToken.trim() && !pageAccessToken.trim()
      ? { accessToken: accessToken.trim() }
      : {}),
    ...(userAccessToken.trim() ? { userAccessToken: userAccessToken.trim() } : {}),
    ...(pageAccessToken.trim() ? { pageAccessToken: pageAccessToken.trim() } : {}),
    ...(targetPageId ? { pageId: targetPageId } : {}),
  });

  const handleVerify = async () => {
    if (!hasAnyToken) return;
    setBusy('verify');
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch('/integrations/meta/token/verify', {
        method: 'POST',
        body: JSON.stringify(buildTokenPayload(pageId.trim() || undefined)),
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
    const isSinglePageToken = verification?.tokenKind === 'PAGE' || Boolean(pageAccessToken.trim());
    if (!hasAnyToken) return;
    if (!isSinglePageToken && !targetPageId) {
      setError(t('meta_token_select_page_required', 'Select a Facebook Page or provide a Page Access Token before connecting.'));
      return;
    }
    setBusy('connect');
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch('/integrations/meta/token/connect', {
        method: 'POST',
        body: JSON.stringify(buildTokenPayload(targetPageId || undefined)),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof body?.message === 'string' ? body.message : t('meta_token_connect_failed', 'Could not bind Facebook Page.'));
      }
      // Clear raw tokens from browser memory immediately after encrypted server persistence.
      setAccessToken('');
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

  const tokenTypeBadge = (kind: TokenVerificationResult['tokenKind']) => {
    if (kind === 'SYSTEM_USER') return t('meta_token_kind_system_user', 'System User Token');
    if (kind === 'PAGE') return t('meta_token_kind_page', 'Page Token');
    if (kind === 'BOTH') return t('meta_token_kind_both', 'User + Page Token');
    return t('meta_token_kind_user', 'User Token');
  };

  return (
    <div className="rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[14px] flex flex-col gap-[12px]">
      <div className="flex flex-wrap items-center justify-between gap-[8px]">
        <div>
          <div className="flex flex-wrap items-center gap-[8px]">
            <span className="text-[13px] font-[600] text-textColor">
              {t('meta_manual_token_title', 'Connect via Meta System User / Page Token')}
            </span>
            <StatusPill status="green" label={t('meta_recommended_internal', 'Recommended for internal teams')} />
          </div>
          <div className="text-[12px] text-newTableText mt-[2px]">
            {t(
              'meta_manual_token_desc',
              'Paste one System User Token (never expires, no Meta App Review needed for your own Business Pages) or a Page Access Token. Losa247 automatically debugs permissions and discovers Pages.',
            )}
          </div>
        </div>
        {!defaultExpanded && (
          <Button secondary type="button" onClick={() => setExpanded((prev) => !prev)}>
            {expanded ? t('close', 'Close') : t('meta_manual_token_open', 'Use Admin Token')}
          </Button>
        )}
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
        <div className="flex flex-col gap-[10px]">
          <label className="flex flex-col gap-[4px] text-[12px] font-[500]">
            {t('meta_single_access_token', 'Meta System User Token or Page Access Token')}
            <input
              type="password"
              autoComplete="off"
              value={accessToken}
              onChange={(e) => setAccessToken(e.target.value)}
              placeholder="EAA..."
              className={inputClass}
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-[8px]">
            <details className="text-[12px] text-newTableText">
              <summary className="cursor-pointer font-[500] text-btnPrimaryAccent">
                {t('meta_system_token_guide_title', 'How to get a never-expiring System User Token (4 steps)')}
              </summary>
              <ol className="mt-[6px] list-decimal ps-[18px] flex flex-col gap-[3px] text-[11px] leading-relaxed">
                <li>{t('meta_system_token_step_1', 'Open Meta Business Settings → Users → System Users and create an Admin System User.')}</li>
                <li>{t('meta_system_token_step_2', 'Assign your Facebook Pages (Full Control / Content + Insights) and your Meta App to that System User.')}</li>
                <li>{t('meta_system_token_step_3', 'Click Generate Token → select your App → Expiration: Never → grant pages_show_list, pages_read_engagement, pages_manage_posts, read_insights.')}</li>
                <li>{t('meta_system_token_step_4', 'Paste the token above, click "Verify Token & Discover Pages", then click "Bind Page" on each Page you want to manage.')}</li>
              </ol>
            </details>

            <div className="flex flex-wrap items-center gap-[8px]">
              <Button
                type="button"
                loading={busy === 'verify'}
                disabled={busy !== null || !hasAnyToken}
                onClick={() => void handleVerify()}
              >
                {t('meta_verify_tokens', 'Verify Token & Discover Pages')}
              </Button>
              {verification && (verification.tokenKind === 'PAGE' || pageId.trim()) && (
                <Button
                  secondary
                  type="button"
                  loading={busy === 'connect'}
                  disabled={busy !== null}
                  onClick={() => void handleConnect()}
                >
                  {t('meta_bind_page', 'Connect Facebook Page')}
                </Button>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowAdvanced((prev) => !prev)}
            className="self-start text-[11px] text-newTableText underline hover:text-textColor"
          >
            {showAdvanced
              ? t('meta_hide_advanced_tokens', 'Hide advanced dual-token / Page ID fields')
              : t('meta_show_advanced_tokens', 'Advanced: specify Page ID or separate User & Page tokens')}
          </button>

          {showAdvanced && (
            <div className="grid grid-cols-1 gap-[10px] rounded-[10px] border border-newTableBorder bg-newBgColor p-[10px] md:grid-cols-3">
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
              <label className="flex flex-col gap-[4px] text-[12px] font-[500]">
                {t('meta_test_page_id', 'Facebook Page ID (optional)')}
                <input
                  type="text"
                  autoComplete="off"
                  value={pageId}
                  onChange={(e) => setPageId(e.target.value)}
                  placeholder="123456789012345"
                  className={inputClass}
                  maxLength={128}
                />
              </label>
            </div>
          )}

          {verification && (
            <div className="rounded-[10px] border border-newTableBorder bg-newBgColor p-[12px] flex flex-col gap-[8px] text-[12px]">
              <div className="flex flex-wrap items-center justify-between gap-[8px]">
                <div className="flex flex-wrap items-center gap-[6px]">
                  <span className="font-[600]">{verification.identity?.name}</span>
                  <StatusPill status="blue" label={tokenTypeBadge(verification.tokenKind)} />
                  {verification.isNeverExpiring && (
                    <StatusPill status="green" label={t('meta_token_never_expires', 'Never expires')} />
                  )}
                </div>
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
              {!verification.isNeverExpiring && verification.expiresAt && (
                <div className="text-newTableText">
                  {t('meta_token_expires', 'Token expires: {{date}}', { date: new Date(verification.expiresAt).toLocaleString() })}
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
                        type="button"
                        loading={busy === 'connect' && pageId === page.id}
                        disabled={busy !== null}
                        onClick={() => {
                          setPageId(page.id);
                          void handleConnect(page.id);
                        }}
                      >
                        {t('meta_bind_this_page', 'Connect this Page')}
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
