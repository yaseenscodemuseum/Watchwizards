import type { Metadata } from 'next';
import { Header } from '@/components/Header.tsx';
import { Group } from './Group.tsx';

export const metadata: Metadata = { title: 'Group movie night' };

export default async function GroupPage({ searchParams }: { searchParams: Promise<{ room?: string }> }) {
  const { room } = await searchParams;
  const invited = typeof room === 'string' ? room.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) : '';
  return <><Header /><main className="page"><Group invited={invited} /></main></>;
}
