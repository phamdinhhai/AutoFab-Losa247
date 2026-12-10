export const dynamic = 'force-dynamic';
import { Metadata } from 'next';
import { ContentLibraryComponent } from '@postmill-ai/frontend/components/library/content-library.component';

export const metadata: Metadata = {
  title: 'Content Library · Losa247 Studio',
  description: 'Unified workspace for drafts, approvals, scheduled and published content.',
};

export default function ContentLibraryPage() {
  return <ContentLibraryComponent />;
}
