import { Metadata } from 'next';
import { IntegrationCenterComponent } from '@postmill-ai/frontend/components/integrations-hub/integration-center.component';

export const metadata: Metadata = {
  title: 'Integration Center',
};

export default function IntegrationsHubPage() {
  return <IntegrationCenterComponent />;
}
