import type { Metadata } from 'next';
import { Header } from '@/components/Header.tsx';
import { Icon } from '@/components/Icon.tsx';
import { Poster } from '@/components/TitleCard.tsx';
import { discover, type Stub } from '@/lib/server/tmdb.ts';
import type { MediaType } from '@/lib/types.ts';

export const metadata: Metadata = { title: 'Popular right now' };
// Rendered per visit, but the TMDB answers behind it are cached, so an outage is never cached as a page
export const dynamic = 'force-dynamic';

const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

function popular(type: MediaType): Promise<Stub[]> {
  const date = type === 'movie' ? 'primary_release_date' : 'first_air_date';
  return discover(type, {
    sort_by: 'popularity.desc', 'vote_count.gte': type === 'movie' ? 20 : 10,
    [`${date}.gte`]: day(-90), [`${date}.lte`]: day(0)
  }).then(list => list.slice(0, 10));
}

export default async function PopularPage() {
  const rows = await Promise.all([popular('movie'), popular('tv')]).catch(error => { console.error(error); return null; });
  return (
    <>
      <Header />
      <main className="page">
        <h1 className="heading">Popular right now</h1>
        {!rows && <p className="notice error">The magic fizzled and popular titles did not load. Please try again later.</p>}
        {rows?.map((titles, i) => (
          <section key={i} className="shelf">
            <h2>{i ? 'New shows' : 'New movies'}</h2>
            <div className="grid">
              {titles.map(t => (
                <a key={t.key} className="tile" href={`https://www.themoviedb.org/${t.type}/${t.id}`} target="_blank" rel="noopener noreferrer">
                  <Poster src={t.poster} title={t.title} />
                  <b>{t.title}</b>
                  <p><span className="score"><Icon name="star" filled />{t.rating.toFixed(1)}</span>{t.genres.slice(0, 2).join(', ')}</p>
                </a>
              ))}
              {!titles.length && <p>Nothing new in the last three months.</p>}
            </div>
          </section>
        ))}
      </main>
    </>
  );
}
