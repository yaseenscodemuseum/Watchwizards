'use client';

import type { ReactNode } from 'react';
import { LANGUAGES } from '@/lib/catalog.ts';
import { toggle, useTaste, type ListName } from '@/lib/taste.ts';
import { titleKey, type Title } from '@/lib/types.ts';
import { Icon, type IconName } from './Icon.tsx';

const KINDS = { stream: 'Stream', free: 'Free', rent: 'Rent or buy' };

export function Poster({ src, title }: { src: string | null; title: string }) {
  if (!src) return <div className="poster empty"><Icon name="film" /><span>{title}</span></div>;
  const at = (w: number) => src.replace('/w500/', `/w${w}/`);
  return (
    <img className="poster" src={src} alt="" loading="lazy" decoding="async" width={500} height={750}
      srcSet={`${at(185)} 185w, ${at(342)} 342w, ${src} 500w`} sizes="(max-width: 700px) 40vw, 300px" />
  );
}

const ACTIONS: [ListName, IconName, string][] = [
  ['watchlist', 'bookmark', 'Watchlist'], ['liked', 'heart', 'Love it'],
  ['seen', 'eye', 'Seen it'], ['disliked', 'no', 'Not for me']
];

export function TasteButtons({ title }: { title: Title }) {
  const taste = useTaste();
  return (
    <div className="taste">
      {ACTIONS.map(([list, icon, label]) => {
        const on = taste[list].some(t => titleKey(t) === title.key);
        return (
          <button key={list} type="button" aria-pressed={on} onClick={() => toggle(list, title)}>
            <Icon name={icon} filled={on && icon !== 'no'} />{label}
          </button>
        );
      })}
    </div>
  );
}

export function TitleCard({ title: t, children }: { title: Title; children?: ReactNode }) {
  const facts = [
    t.year, t.certification,
    t.seasons ? `${t.seasons} season${t.seasons > 1 ? 's' : ''}` : t.runtime ? `${Math.floor(t.runtime / 60)}h ${t.runtime % 60}m` : null,
    LANGUAGES[t.language]
  ].filter(Boolean);
  return (
    <article className="panel title-card">
      <Poster src={t.poster} title={t.title} />
      <div className="title-body">
        <h2>{t.title}</h2>
        <p className="facts">
          <span className="score"><Icon name="star" filled />
            {t.imdbRating ? `${t.imdbRating.toFixed(1)} IMDb` : t.rating ? `${t.rating.toFixed(1)} TMDB` : 'Not rated'}</span>
          {t.rottenTomatoes && <span>{t.rottenTomatoes} Rotten Tomatoes</span>}
          {facts.map(f => <span key={f}>{f}</span>)}
        </p>
        {t.reason && <p className="reason">{t.reason}</p>}
        <p className="overview">{t.overview}</p>
        <p className="credits">
          {t.genres.length > 0 && <span>{t.genres.slice(0, 4).join(', ')}</span>}
          {t.director && <span>{t.type === 'tv' ? 'Created' : 'Directed'} by {t.director}</span>}
          {t.cast.length > 0 && <span>With {t.cast.slice(0, 3).join(', ')}</span>}
        </p>

        {t.watch.length > 0 && (
          <div className="watch">
            {(['stream', 'free', 'rent'] as const).map(kind => {
              const options = t.watch.filter(w => w.kind === kind);
              return options.length > 0 && (
                <p key={kind}><b>{KINDS[kind]}</b> {options.map(o => o.name).join(', ')}
                  {kind === 'stream' && t.onYourServices && <em>You have this</em>}</p>
              );
            })}
            <small>Availability by JustWatch</small>
          </div>
        )}

        <div className="links">
          {t.watchUrl && <a className="button small" href={t.watchUrl} target="_blank" rel="noopener noreferrer">Where to watch</a>}
          {t.trailerUrl && <a className="button small quiet" href={t.trailerUrl} target="_blank" rel="noopener noreferrer"><Icon name="play" filled />Trailer</a>}
          {t.imdbUrl && <a href={t.imdbUrl} target="_blank" rel="noopener noreferrer">IMDb</a>}
          <a href={t.tmdbUrl} target="_blank" rel="noopener noreferrer">TMDB</a>
        </div>
        {children ?? <TasteButtons title={t} />}
      </div>
    </article>
  );
}

/** One title in focus with the rest in reach: the same layout on phone and desktop. */
export function Deck({ titles, index, onSelect, mark, children }: {
  titles: Title[]; index: number; onSelect: (i: number) => void;
  mark?: (t: Title) => string | undefined; children?: (t: Title) => ReactNode;
}) {
  const current = titles[Math.min(index, titles.length - 1)];
  return (
    <div className="deck">
      <div className="strip" role="group" aria-label="Your titles" onKeyDown={e => {
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        const next = (index + step + titles.length) % titles.length;
        onSelect(next);
        (e.currentTarget.children[next] as HTMLElement).focus();
      }}>
        {titles.map((t, i) => (
          <button key={t.key} type="button" aria-current={t === current} aria-label={t.title} onClick={() => onSelect(i)}>
            <Poster src={t.poster} title={t.title} />
            {mark?.(t) && <span className="mark">{mark(t)}</span>}
          </button>
        ))}
      </div>
      <TitleCard key={current.key} title={current}>{children?.(current)}</TitleCard>
    </div>
  );
}
