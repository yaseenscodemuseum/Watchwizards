import type { Metadata } from 'next';
import { Header } from '@/components/Header.tsx';
import { Lists } from './Lists.tsx';

export const metadata: Metadata = { title: 'Watchlist' };

export default function WatchlistPage() {
  return <><Header /><main className="page"><h1 className="heading">Your shelf</h1><Lists /></main></>;
}
