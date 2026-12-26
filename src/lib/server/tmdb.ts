import type { MediaType, TitleRef, WatchOption } from '../types.ts';
import { titleKey } from '../types.ts';
import { GENRE_NAMES } from '../catalog.ts';
import { bestMatch, type MatchTarget, type Rankable } from '../ranking.ts';
import { limiter, sleep, UserError } from './http.ts';

const IMAGE = 'https://image.tmdb.org/t/p';
const DAY = 86400;
// TMDB asks for fewer than ~40 requests a second.
const slot = limiter(12);

export const tmdbConfigured = () => !!process.env.TMDB_API_KEY;

type Json = Record<string, any>;
type Params = Record<string, string | number | undefined>;

export async function tmdb(path: string, params: Params = {}, revalidate = DAY): Promise<Json> {
  if (!tmdbConfigured()) throw new UserError('The movie database is not connected yet (TMDB_API_KEY is missing).', 503);
  const query = new URLSearchParams({ api_key: process.env.TMDB_API_KEY! });
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') query.set(k, String(v));
  const base = process.env.TMDB_BASE_URL || 'https://api.themoviedb.org/3';

  return slot(async () => {
    for (let attempt = 0; ; attempt++) {
      let status = 0, wait = 300 * 2 ** attempt;
      try {
        const response = await fetch(`${base}${path}?${query}`, {
          signal: AbortSignal.timeout(6000),
          next: { revalidate }
        } as RequestInit);
        if (response.ok) return await response.json() as Json;
        status = response.status;
        wait = Math.min(3000, Number(response.headers.get('retry-after')) * 1000 || wait);
      } catch { /* network error or timeout: retry below */ }
      // Other 4xx answers will not change, so retrying only wastes time.
      if (attempt >= 2 || (status >= 400 && status < 500 && status !== 429)) {
        throw new Error(`TMDB ${path} failed (${status || 'network'})`);
      }
      await sleep(wait);
    }
  });
}

/** A search/list result: cheap to get, and enough to pre-rank on. */
export interface Stub extends Rankable, TitleRef {
  names: string[];
  votes: number;
  rating: number;
  overview: string;
  poster: string | null;
  releaseDate: string | null;
}

export function toStub(raw: Json, type: MediaType): Stub {
  const releaseDate = raw.release_date || raw.first_air_date || null;
  const id = Number(raw.id);
  return {
    id, type, key: titleKey({ type, id }),
    title: raw.title || raw.name || '',
    names: [raw.title, raw.name, raw.original_title, raw.original_name].filter(Boolean),
    year: releaseDate ? Number(releaseDate.slice(0, 4)) || null : null,
    releaseDate,
    language: raw.original_language || '',
    genres: (raw.genre_ids ?? raw.genres?.map((g: Json) => g.id) ?? [])
      .map((g: number) => GENRE_NAMES[g]).filter(Boolean),
    votes: raw.vote_count || 0,
    rating: raw.vote_average || 0,
    overview: raw.overview || '',
    poster: raw.poster_path ? `${IMAGE}/w500${raw.poster_path}` : null
  };
}

const stubs = (data: Json, type: MediaType): Stub[] =>
  (data.results ?? []).filter((r: Json) => !r.adult).map((r: Json) => toStub(r, type));

/** Find the entry a title refers to, trying each media type and spelling. */
export async function findTitle(target: MatchTarget, types: MediaType[]): Promise<Stub | null> {
  for (const type of types) {
    for (const query of [...new Set(target.names.filter(Boolean))]) {
      const match = bestMatch(target, stubs(await tmdb(`/search/${type}`, { query }), type));
      if (match) return match;
    }
  }
  return null;
}

export async function recommendedFrom(ref: { id: number; type: MediaType }): Promise<Stub[]> {
  return stubs(await tmdb(`/${ref.type}/${ref.id}/recommendations`), ref.type);
}

export async function discover(type: MediaType, params: Params): Promise<Stub[]> {
  return stubs(await tmdb(`/discover/${type}`, { include_adult: 'false', ...params }), type);
}

export async function keywordId(name: string): Promise<number | null> {
  const data = await tmdb('/search/keyword', { query: name }, 7 * DAY);
  const exact = (data.results ?? []).find((k: Json) => String(k.name).toLowerCase() === name.toLowerCase());
  return exact?.id ?? null;
}

export async function personId(name: string): Promise<number | null> {
  return (await tmdb('/search/person', { query: name }, 7 * DAY)).results?.[0]?.id ?? null;
}

export interface Details {
  runtime: number | null;
  seasons: number | null;
  certification: string | null;
  adultsOnly: boolean;
  director: string;
  cast: string[];
  crew: string[];
  imdbId: string | null;
  trailerUrl: string | null;
  watch: WatchOption[];
  watchUrl: string | null;
}

const ADULT_CERTIFICATES = new Set(['NC-17', '18', 'R18', '18+', 'X', 'R18+', 'A', 'M/18', 'R21']);

function certificates(data: Json, type: MediaType): Record<string, string> {
  const rows: Json[] = (type === 'movie' ? data.release_dates : data.content_ratings)?.results ?? [];
  return Object.fromEntries(rows.map(r => [r.iso_3166_1, type === 'movie'
    ? r.release_dates?.find((d: Json) => d.certification)?.certification ?? '' : r.rating ?? '']));
}

/** One request returns credits, ids, trailer, age rating and where to watch. */
export async function getDetails(ref: { id: number; type: MediaType }, region: string): Promise<Details> {
  const { id, type } = ref;
  const data = await tmdb(`/${type}/${id}`, {
    append_to_response: `credits,external_ids,videos,watch/providers,${type === 'movie' ? 'release_dates' : 'content_ratings'}`
  });
  const crew: Json[] = data.credits?.crew ?? [];
  const director = type === 'movie'
    ? crew.find(c => c.job === 'Director')?.name : data.created_by?.[0]?.name;
  const certs = certificates(data, type);
  const video = (data.videos?.results ?? [])
    .filter((v: Json) => v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser'))
    .sort((a: Json, b: Json) => Number(b.type === 'Trailer') - Number(a.type === 'Trailer')
      || Number(!!b.official) - Number(!!a.official))[0];
  const local = data['watch/providers']?.results?.[region] ?? {};
  const seen = new Set<number>();
  const watch = ([['flatrate', 'stream'], ['free', 'free'], ['ads', 'free'], ['rent', 'rent'], ['buy', 'rent']] as const)
    .flatMap(([field, kind]) => (local[field] ?? []).map((p: Json): WatchOption => ({
      id: p.provider_id, name: p.provider_name, kind,
      logo: p.logo_path ? `${IMAGE}/w92${p.logo_path}` : null
    })))
    .filter(p => !seen.has(p.id) && !!seen.add(p.id));
  return {
    runtime: (type === 'movie' ? data.runtime : data.episode_run_time?.[0]) || null,
    seasons: data.number_of_seasons || null,
    certification: certs[region] || certs.US || null,
    adultsOnly: ADULT_CERTIFICATES.has(certs[region] || certs.US || ''),
    director: director || '',
    cast: (data.credits?.cast ?? []).slice(0, 20).map((c: Json) => c.name),
    crew: [...new Set(crew.map(c => c.name as string))],
    imdbId: data.external_ids?.imdb_id || data.imdb_id || null,
    trailerUrl: video ? `https://www.youtube.com/watch?v=${encodeURIComponent(video.key)}` : null,
    watch,
    watchUrl: local.link || null
  };
}

export async function listServices(region: string): Promise<{ id: number; name: string; logo: string | null }[]> {
  const data = await tmdb('/watch/providers/movie', { watch_region: region }, 7 * DAY);
  return (data.results ?? [])
    .sort((a: Json, b: Json) =>
      (a.display_priorities?.[region] ?? a.display_priority) - (b.display_priorities?.[region] ?? b.display_priority))
    .slice(0, 18)
    .map((p: Json) => ({
      id: p.provider_id, name: p.provider_name, logo: p.logo_path ? `${IMAGE}/w92${p.logo_path}` : null
    }));
}

/** Real IMDb and Rotten Tomatoes scores; optional (OMDb is free up to 1,000 a day). */
export async function criticScores(imdbId: string | null): Promise<{ imdb: number | null; rt: string | null }> {
  const none = { imdb: null, rt: null };
  if (!imdbId || !process.env.OMDB_API_KEY) return none;
  try {
    const query = new URLSearchParams({ apikey: process.env.OMDB_API_KEY, i: imdbId });
    const response = await fetch(`${process.env.OMDB_BASE_URL || 'https://www.omdbapi.com/'}?${query}`, {
      signal: AbortSignal.timeout(2500), next: { revalidate: 7 * DAY }
    } as RequestInit);
    if (!response.ok) return none;
    const data = await response.json() as Json;
    return {
      imdb: Number(data.imdbRating) || null,
      rt: data.Ratings?.find((r: Json) => r.Source === 'Rotten Tomatoes')?.Value ?? null
    };
  } catch {
    return none;
  }
}
