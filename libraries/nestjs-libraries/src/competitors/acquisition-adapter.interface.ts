import type {
  CompetitorAdapterType,
  CompetitorPlatform,
} from '@postmill-ai/nestjs-libraries/dtos/competitors/competitors.dto';

export interface CompetitorMetrics {
  likes?: number;
  comments?: number;
  shares?: number;
  views?: number;
}

export interface NormalizedCompetitorItem {
  externalId?: string | null;
  platform: CompetitorPlatform;
  canonicalUrl?: string | null;
  authorName?: string | null;
  authorUrl?: string | null;
  title?: string | null;
  content: string;
  mediaUrls?: string[];
  publishedAt?: Date | null;
  metrics?: CompetitorMetrics | null;
  language?: string | null;
  rawMetadata?: Record<string, unknown> | null;
}

export interface AdapterFetchContext {
  sourceId: string;
  organizationId: string;
  sourceUrl?: string | null;
  externalSourceId?: string | null;
  platform: CompetitorPlatform;
  decryptedAccessToken?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface AdapterFetchResult {
  items: NormalizedCompetitorItem[];
  authStatus?: 'NONE' | 'CONNECTED' | 'EXPIRED' | 'REVOKED' | 'ERROR';
  warning?: string;
}

export interface CompetitorAdapterCapability {
  adapterType: CompetitorAdapterType;
  label: string;
  description: string;
  supportedPlatforms: CompetitorPlatform[];
  authMode: 'none' | 'user_browser_session' | 'oauth_or_token';
  supportsAutomatedSync: boolean;
  requiresCredentials: boolean;
  complianceNote: string;
  disabledModes?: string[];
}

export interface CompetitorAcquisitionAdapter {
  readonly capability: CompetitorAdapterCapability;
  fetchItems(context: AdapterFetchContext): Promise<AdapterFetchResult>;
  purgeOrgAuthState?(organizationId: string): Promise<void>;
  verifyConnection?(context: AdapterFetchContext): Promise<{
    ok: boolean;
    authStatus: 'NONE' | 'CONNECTED' | 'EXPIRED' | 'ERROR';
    message: string;
    profile?: unknown;
  }>;
}
