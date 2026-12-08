import { Metadata } from 'next';
import { AutomationCenterComponent } from '@postmill-ai/frontend/components/automation/automation-center.component';

export const metadata: Metadata = {
  title: 'Automation Center',
};

export default function AutomationPage() {
  return <AutomationCenterComponent />;
}
