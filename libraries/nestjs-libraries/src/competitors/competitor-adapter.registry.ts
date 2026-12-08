import { Injectable } from '@nestjs/common';
import type { CompetitorAdapterType } from '@postmill-ai/nestjs-libraries/dtos/competitors/competitors.dto';
import type {
  CompetitorAcquisitionAdapter,
  CompetitorAdapterCapability,
} from './acquisition-adapter.interface';
import { RssFeedAdapter } from './adapters/rss-feed.adapter';
import { WebsiteUrlAdapter } from './adapters/website-url.adapter';
import { FacebookGraphApiAdapter } from './adapters/facebook-graph-api.adapter';
import {
  BrowserClipAdapter,
  ManualImportAdapter,
} from './adapters/manual-and-clip.adapters';
import { MetaAdLibraryAdapter } from './adapters/meta-ad-library.adapter';
import { FacebookGqlBridgeAdapter } from './adapters/facebook-gql-bridge.adapter';
import { FacebookGqlCollectorAdapter } from './adapters/facebook-gql-collector.adapter';

@Injectable()
export class CompetitorAdapterRegistry {
  private readonly adapters = new Map<
    CompetitorAdapterType,
    CompetitorAcquisitionAdapter
  >();

  constructor() {
    this.register(new FacebookGqlCollectorAdapter());
    this.register(new ManualImportAdapter());
    this.register(new BrowserClipAdapter());
    this.register(new FacebookGraphApiAdapter());
    this.register(new MetaAdLibraryAdapter());
    this.register(new RssFeedAdapter());
    this.register(new WebsiteUrlAdapter());
    this.register(new FacebookGqlBridgeAdapter());
  }

  register(adapter: CompetitorAcquisitionAdapter): void {
    this.adapters.set(adapter.capability.adapterType, adapter);
  }

  getAdapter(type: CompetitorAdapterType): CompetitorAcquisitionAdapter {
    const adapter = this.adapters.get(type);
    if (!adapter) {
      throw new Error(`Unsupported competitor acquisition adapter: ${type}`);
    }
    return adapter;
  }

  getCapabilities(): CompetitorAdapterCapability[] {
    return Array.from(this.adapters.values()).map((a) => a.capability);
  }
}
