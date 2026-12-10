export const dynamic = 'force-dynamic';
import { Login } from '@postmill-ai/frontend/components/auth/login';
import { Metadata } from 'next';
export const metadata: Metadata = {
  title: `Sign In · Losa247 Studio`,
  description: '',
};
export default async function Auth() {
  return <Login />;
}
