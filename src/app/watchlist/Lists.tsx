'use client';

import Link from 'next/link';
import { Icon } from '@/components/Icon.tsx';
import { Poster } from '@/components/TitleCard.tsx';
import { toggle, useTaste, type ListName } from '@/lib/taste.ts';
import { titleKey } from '@/lib/types.ts';

const LISTS: [ListName, string][] = [['watchlist', 'To watch'], ['liked', 'Loved'], ['seen', 'Seen'], ['disliked', 'Not for me']];

export function Lists() {
  const taste = useTaste();
  if (LISTS.every(([name]) => !taste[name].length)) {
    return (
      <div className="panel form narrow">
        <p>Nothing here yet. Save titles from your recommendations and they will wait for you on this device.</p>
        <Link href="/solo" className="button">Find something</Link>
      </div>
    );
  }
  return (
    <>
      <p className="notice">Saved on this device only. Loved titles steer your recommendations, and seen or disliked ones do not come back.</p>
      {LISTS.filter(([name]) => taste[name].length).map(([name, label]) => (
        <section key={name} className="shelf">
          <h2>{label}</h2>
          <div className="grid">
            {taste[name].map(t => (
              <div key={titleKey(t)} className="tile">
                <a href={t.url} target="_blank" rel="noopener noreferrer"><Poster src={t.poster} title={t.title} /><b>{t.title}</b></a>
                <p>{t.year}<button aria-label={`Remove ${t.title} from ${label}`}
                  onClick={() => toggle(name, { ...t, tmdbUrl: t.url })}><Icon name="no" /></button></p>
              </div>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
