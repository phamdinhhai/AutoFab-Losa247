import type {
  AdapterFetchContext,
  AdapterFetchResult,
  CompetitorAcquisitionAdapter,
} from '../acquisition-adapter.interface';

export class ManualImportAdapter implements CompetitorAcquisitionAdapter {
  readonly capability = {
    adapterType: 'MANUAL_IMPORT' as const,
    label: 'Manual & Structured Import (Paste / JSON / CSV)',
    description:
      'Immediately ingests competitor posts pasted by team members or bulk-imported via JSON/CSV (works for Facebook Pages, Groups, Ads Library exports, TikTok, or articles with zero external API blockers).',
    supportedPlatforms: ['facebook', 'web', 'youtube', 'instagram', 'tiktok', 'other'] as const as any,
    authMode: 'none' as const,
    supportsAutomatedSync: false,
    requiresCredentials: false,
    complianceNote:
      'User-supplied authorized competitor content; deduplicated and persisted directly in PostgreSQL.',
  };

  async fetchItems(_context: AdapterFetchContext): Promise<AdapterFetchResult> {
    return {
      items: [],
      authStatus: 'NONE',
      warning:
        'Manual Import sources are push-based. Use the Import Post or Bulk CSV/JSON Import action to add items.',
    };
  }
}

export class BrowserClipAdapter implements CompetitorAcquisitionAdapter {
  readonly capability = {
    adapterType: 'BROWSER_CLIP' as const,
    label: 'Human-Assisted Browser Extension Clipper',
    description:
      'Captures the active Facebook post or web article viewed in the user’s authenticated Chrome session via Postmill’s MV3 extension with a single click.',
    supportedPlatforms: ['facebook', 'web', 'youtube', 'instagram', 'tiktok', 'other'] as const as any,
    authMode: 'user_browser_session' as const,
    supportsAutomatedSync: false,
    requiresCredentials: false,
    complianceNote:
      'Strictly user-initiated (activeTab permission only). Never collects background browsing history, never reads Facebook passwords or session cookies.',
  };

  async fetchItems(_context: AdapterFetchContext): Promise<AdapterFetchResult> {
    return {
      items: [],
      authStatus: 'NONE',
      warning:
        'Browser Extension sources receive clips pushed from the Postmill Chrome extension.',
    };
  }
}
