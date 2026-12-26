import type { Metadata } from 'next';
import { Header } from '@/components/Header.tsx';
import { Solo } from './Solo.tsx';

export const metadata: Metadata = { title: 'Solo' };

export default function SoloPage() {
  return <><Header /><main className="page"><Solo /></main></>;
}
