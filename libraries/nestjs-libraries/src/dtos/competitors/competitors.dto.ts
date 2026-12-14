import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export const COMPETITOR_ADAPTER_TYPES = [
  'FACEBOOK_GQL_COLLECTOR',
  'MANUAL_IMPORT',
  'BROWSER_CLIP',
  'FACEBOOK_GRAPH_API',
  'META_AD_LIBRARY',
  'RSS_FEED',
  'WEBSITE_URL',
  'FACEBOOK_GQL_BRIDGE',
] as const;

export type CompetitorAdapterType = (typeof COMPETITOR_ADAPTER_TYPES)[number];

export const COMPETITOR_PLATFORMS = [
  'facebook',
  'web',
  'youtube',
  'instagram',
  'tiktok',
  'other',
] as const;

export type CompetitorPlatform = (typeof COMPETITOR_PLATFORMS)[number];

export const COMPETITOR_ITEM_STATUSES = [
  'NEW',
  'ANALYZED',
  'SELECTED',
  'GENERATED',
  'DISMISSED',
] as const;

export type CompetitorItemStatus = (typeof COMPETITOR_ITEM_STATUSES)[number];

export const COMPETITOR_SOURCE_AUTHZ_STATUSES = [
  'PENDING',
  'AUTHORIZED',
  'SUSPENDED',
] as const;

export type CompetitorSourceAuthorizationStatus =
  (typeof COMPETITOR_SOURCE_AUTHZ_STATUSES)[number];

export class CreateCompetitorSourceDto {
  @IsString()
  @MaxLength(200)
  name: string;

  @IsIn(COMPETITOR_ADAPTER_TYPES)
  adapterType: CompetitorAdapterType;

  @IsOptional()
  @IsIn(COMPETITOR_PLATFORMS)
  platform?: CompetitorPlatform;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  sourceUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  externalSourceId?: string;

  /**
   * User-provided access token (e.g., authorized Meta Graph API token).
   * Encrypted at rest via EncryptionService and never returned in API responses.
   */
  @IsOptional()
  @IsString()
  @MaxLength(32000)
  accessToken?: string;

  @IsOptional()
  @IsDateString()
  tokenExpiresAt?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsBoolean()
  autoSyncEnabled?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(15)
  @Max(10080)
  syncIntervalMinutes?: number;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}

export class UpdateCompetitorSourceDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsIn(COMPETITOR_PLATFORMS)
  platform?: CompetitorPlatform;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  sourceUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  externalSourceId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32000)
  accessToken?: string;

  @IsOptional()
  @IsDateString()
  tokenExpiresAt?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsBoolean()
  autoSyncEnabled?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(15)
  @Max(10080)
  syncIntervalMinutes?: number;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}

export class UpdateCompetitorSourceAuthorizationDto {
  @IsIn(COMPETITOR_SOURCE_AUTHZ_STATUSES)
  authorizationStatus: CompetitorSourceAuthorizationStatus;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  authorizationNote?: string;
}

export class CompetitorMetricsDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  likes?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  comments?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  shares?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  views?: number;
}

export class ManualImportItemDto {
  @IsOptional()
  @IsString()
  sourceId?: string;

  @IsOptional()
  @IsIn(COMPETITOR_PLATFORMS)
  platform?: CompetitorPlatform;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  externalId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  url?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  authorName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  authorUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  title?: string;

  @IsString()
  @MaxLength(50000)
  content: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(20)
  mediaUrls?: string[];

  @IsOptional()
  @IsDateString()
  publishedAt?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CompetitorMetricsDto)
  metrics?: CompetitorMetricsDto;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  language?: string;
}

export class BulkImportCompetitorItemsDto {
  @IsOptional()
  @IsString()
  sourceId?: string;

  @IsOptional()
  @IsIn(COMPETITOR_PLATFORMS)
  defaultPlatform?: CompetitorPlatform;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ManualImportItemDto)
  items?: ManualImportItemDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500000)
  csvText?: string;
}

export class BrowserClipDto {
  @IsOptional()
  @IsString()
  sourceId?: string;

  @IsOptional()
  @IsIn(COMPETITOR_PLATFORMS)
  platform?: CompetitorPlatform;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  externalId?: string;

  @IsString()
  @MaxLength(2000)
  url: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  authorName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  authorUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  title?: string;

  @IsString()
  @MaxLength(50000)
  content: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(20)
  mediaUrls?: string[];

  @IsOptional()
  @IsDateString()
  publishedAt?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CompetitorMetricsDto)
  metrics?: CompetitorMetricsDto;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  language?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  clipperVersion?: string;

  @IsOptional()
  @IsBoolean()
  autoAnalyze?: boolean;

  @IsOptional()
  @IsBoolean()
  autoGenerateDraft?: boolean;

  @IsOptional()
  @IsString()
  brandId?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(10)
  integrationIds?: string[];
}

export class QueryCompetitorItemsDto {
  /** Limit results to Ad Library items. */
  @IsOptional()
  @IsIn(['true'])
  adsOnly?: 'true';

  @IsOptional()
  @IsString()
  sourceId?: string;

  @IsOptional()
  @IsIn(COMPETITOR_ITEM_STATUSES)
  status?: CompetitorItemStatus;

  @IsOptional()
  @IsIn(COMPETITOR_PLATFORMS)
  platform?: CompetitorPlatform;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  minScore?: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  topic?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @IsIn(['score', 'recent', 'published'])
  sortBy?: 'score' | 'recent' | 'published';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}

export class UpdateCompetitorItemStatusDto {
  @IsIn(COMPETITOR_ITEM_STATUSES)
  status: CompetitorItemStatus;
}

export class AnalyzeCompetitorItemDto {
  @IsOptional()
  @IsString()
  brandId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  language?: string;
}

export class AnalyzeBatchCompetitorItemsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(25)
  @IsString({ each: true })
  itemIds: string[];

  @IsOptional()
  @IsString()
  brandId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  language?: string;
}

export class GenerateDraftFromCompetitorDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  integrationIds: string[];

  @IsOptional()
  @IsString()
  brandId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  language?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  tone?: string;

  @IsOptional()
  @IsIn(['post', 'carousel', 'video', 'story'])
  format?: 'post' | 'carousel' | 'video' | 'story';

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  extraInstructions?: string;

  @IsOptional()
  @IsBoolean()
  generateMedia?: boolean;

  @IsOptional()
  @IsString()
  campaignId?: string;

  @IsOptional()
  @IsDateString()
  publishDate?: string;

  @IsOptional()
  @IsBoolean()
  forceRegenerate?: boolean;

  @IsOptional()
  @IsString()
  existingPostId?: string;
}

export class CreateAutomationRuleDto {
  @IsString()
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsString()
  brandId?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  sourceIds?: string[];

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  integrationIds: string[];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  scheduleCron?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  minScoreThreshold?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  maxDraftsPerRun?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  dailyDraftCap?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  maxItemAgeDays?: number;

  @IsOptional()
  @IsBoolean()
  generateMedia?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  language?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  tone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  extraInstructions?: string;
}

export class UpdateAutomationRuleDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsString()
  brandId?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  sourceIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  integrationIds?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  scheduleCron?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  minScoreThreshold?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  maxDraftsPerRun?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  dailyDraftCap?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  maxItemAgeDays?: number;

  @IsOptional()
  @IsBoolean()
  generateMedia?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  language?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  tone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  extraInstructions?: string;
}

export class CreateClipperKeyDto {
  @IsString()
  @MaxLength(120)
  name: string;

  @IsOptional()
  @IsDateString()
  expiresAt?: string;
}

export const RESEARCH_INSIGHT_KINDS = [
  'OBSERVATION',
  'AI_PROPOSAL',
  'HUMAN_VERIFIED',
] as const;
export type ResearchInsightKind = (typeof RESEARCH_INSIGHT_KINDS)[number];

export class CreateResearchInsightDto {
  @IsString()
  @MaxLength(200)
  title: string;

  @IsString()
  @MaxLength(4000)
  summary: string;

  /** Human observations and AI proposals start unverified; HUMAN_VERIFIED requires explicit verification. */
  @IsOptional()
  @IsIn(['OBSERVATION', 'AI_PROPOSAL'])
  kind?: 'OBSERVATION' | 'AI_PROPOSAL';

  @IsOptional()
  @IsString()
  brandId?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  evidenceItemIds: string[];

  @IsOptional()
  @IsString()
  @MaxLength(120)
  aiExecutionId?: string;
}

export class VerifyResearchInsightDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  verificationNote?: string;
}
