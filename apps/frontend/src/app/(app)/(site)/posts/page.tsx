export const dynamic = 'force-dynamic';
import { DistributionWorkspace } from '@postmill-ai/frontend/components/launches/distribution-workspace';
import { Metadata } from 'next';
export const metadata: Metadata = {
  title: `Losa247 Calendar & Distribution`,
  description: '',
};
export default async function Index() {
  return <DistributionWorkspace />;
}
