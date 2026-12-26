'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [['/solo', 'Solo'], ['/group', 'Group'], ['/popular', 'Popular'], ['/watchlist', 'Watchlist']];

export function Header() {
  const pathname = usePathname();
  return (
    <header className="header">
      <Link href="/" className="wordmark">WatchWizards</Link>
      <nav aria-label="Main">
        {LINKS.map(([href, label]) => (
          <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined}>{label}</Link>
        ))}
      </nav>
    </header>
  );
}
