'use client';

import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import useSWR from 'swr';

export interface AdapterCapability {
  adapterType: string;
  label: string;
  description: string;
  supportedPlatforms: string[];
  authMode: 'none' | 'user_browser_session' | 'oauth_or_token';
  supportsAutomatedSync: boolean;
  requiresCredentials: boolean;
  complianceNote: string;
}

export interface CompetitorSourceItem {
  id: string;
  name: string;
  adapterType: string;
  platform: string;
  sourceUrl?: string | null;
  externalSourceId?: string | null;
  hasCredentials: boolean;
  authStatus: string;
  authorizationStatus?: 'PENDING' | 'AUTHORIZED' | 'SUSPENDED' | string;
  authorizationNote?: string | null;
  authorizedAt?: string | null;
  tokenExpiresAt?: string | null;
  active: boolean;
  autoSyncEnabled?: boolean;
  syncIntervalMinutes?: number;
  lastSyncedAt?: string | null;
  lastSyncStatus?: string | null;
  lastSyncError?: string | null;
  _count?: { items: number };
}

export interface CompetitorContentItemRecord {
  id: string;
  sourceId?: string | null;
  adapterType: string;
  platform: string;
  canonicalUrl?: string | null;
  authorName?: string | null;
  title?: string | null;
  content: string;
  mediaUrls?: string[] | null;
  publishedAt?: string | null;
  metrics?: {
    likes?: number;
    comments?: number;
    shares?: number;
    views?: number;
  } | null;
  status: string;
  aiOverallScore?: number | null;
  aiRelevanceScore?: number | null;
  aiBrandFitScore?: number | null;
  aiEngagementScore?: number | null;
  aiSummary?: string | null;
  aiKeyTakeaways?: string[] | null;
  aiTopics?: string[] | null;
  aiContentAngle?: string | null;
  aiHookIdea?: string | null;
  aiRecommendedFormat?: string | null;
  aiReasoning?: string | null;
  generatedPostId?: string | null;
  createdAt: string;
  source?: { id: string; name: string; adapterType: string; platform: string } | null;
}

export interface AutomationRuleRecord {
  id: string;
  name: string;
  active: boolean;
  brandId?: string | null;
  sourceIds?: string[] | null;
  integrationIds: string[];
  scheduleCron: string;
  minScoreThreshold: number;
  maxDraftsPerRun: number;
  dailyDraftCap?: number;
  maxItemAgeDays?: number;
  generateMedia: boolean;
  language: string;
  tone?: string | null;
  extraInstructions?: string | null;
  lastRunAt?: string | null;
  lastRunStatus?: string | null;
  lastRunSummary?: string | null;
  lastRunDraftCount: number;
}

export interface GroupTargetRecord {
  id: string;
  name: string;
  groupUrl: string;
  groupId?: string | null;
  category?: string | null;
  notes?: string | null;
  active: boolean;
  _count?: { distributions: number };
}

export interface GroupDistributionRecord {
  id: string;
  postId: string;
  targetId: string;
  status: 'PENDING' | 'SHARED' | 'SKIPPED';
  customCaption?: string | null;
  externalPostUrl?: string | null;
  notes?: string | null;
  sharedAt?: string | null;
  target: GroupTargetRecord;
  post: {
    id: string;
    content: string;
    state: string;
    approvalStatus?: string | null;
    publishDate: string;
    releaseURL?: string | null;
  };
}

export interface ExecutionLogRecord {
  id: string;
  kind: string;
  entityId?: string | null;
  entityName?: string | null;
  status: string;
  itemsReceived: number;
  itemsInserted: number;
  itemsUpdated: number;
  duplicatesSkipped: number;
  draftsCreated: number;
  summary?: string | null;
  error?: string | null;
  startedAt: string;
  completedAt?: string | null;
}

export const useCompetitorAdapters = () => {
  const fetch = useFetch();
  return useSWR<{ adapters: AdapterCapability[] }>(
    '/competitors/adapters',
    (url: string) => fetch(url).then((r) => r.json()),
  );
};

export const useCompetitorSources = () => {
  const fetch = useFetch();
  return useSWR<CompetitorSourceItem[]>('/competitors/sources', (url: string) =>
    fetch(url).then((r) => r.json()),
  );
};

export const useCompetitorItems = (queryString: string) => {
  const fetch = useFetch();
  return useSWR<{ items: CompetitorContentItemRecord[]; total: number }>(
    `/competitors/items${queryString ? `?${queryString}` : ''}`,
    (url: string) => fetch(url).then((r) => r.json()),
  );
};

export const useAutomationRules = () => {
  const fetch = useFetch();
  return useSWR<AutomationRuleRecord[]>('/competitors/automation-rules', (url: string) =>
    fetch(url).then((r) => r.json()),
  );
};

export const useCompetitorHistory = () => {
  const fetch = useFetch();
  return useSWR<ExecutionLogRecord[]>('/competitors/history', (url: string) =>
    fetch(url).then((r) => r.json()),
  );
};

export const useGroupTargets = () => {
  const fetch = useFetch();
  return useSWR<GroupTargetRecord[]>('/group-distribution/targets', (url: string) =>
    fetch(url).then((r) => r.json()),
  );
};

export const useGroupDistributionQueue = () => {
  const fetch = useFetch();
  return useSWR<GroupDistributionRecord[]>('/group-distribution/queue', (url: string) =>
    fetch(url).then((r) => r.json()),
  );
};

export const useIntegrationsForCompetitors = () => {
  const fetch = useFetch();
  return useSWR<{ integrations: Array<{ id: string; name: string; providerIdentifier: string; disabled?: boolean }> }>(
    '/integrations/list',
    (url: string) => fetch(url).then((r) => r.json()),
  );
};

export const useBrandsForCompetitors = () => {
  const fetch = useFetch();
  return useSWR<Array<{ id: string; name: string; isDefault?: boolean }>>(
    '/brands',
    (url: string) => fetch(url).then((r) => r.json()),
  );
};
