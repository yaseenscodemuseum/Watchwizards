'use client';

import { useEffect, useState } from 'react';
import { Icon } from './Icon.tsx';

const PHRASES = [
  'Consulting the ancient scrolls', 'Gathering magical ingredients', 'Channeling the power of cinema',
  'Searching the past for a movie to cast', 'Casting the perfect spell'
];

export function Loading({ children }: { children?: string }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setI(n => (n + 1) % PHRASES.length), 2800);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="loading" role="status">
      <Icon name="hat" />
      <p key={i}>{children ?? PHRASES[i]}…</p>
    </div>
  );
}
