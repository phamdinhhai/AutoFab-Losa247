import { Metadata } from 'next';
import { AiContentStudioComponent } from '@postmill-ai/frontend/components/studio/ai-content-studio.component';

export const metadata: Metadata = {
  title: 'AI Content Studio',
};

export default function StudioPage() {
  return <AiContentStudioComponent />;
}
