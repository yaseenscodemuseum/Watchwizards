import { createHash } from 'node:crypto';
import { genreIds, keywordGenres } from '../catalog.ts';
import { diversify, fuseRanks, groupFit, qualityScore, similarity, vibeScore } from '../ranking.ts';
import { titleKey, type MediaType, type Preferences, type RecommendRequest, type RecommendResponse, type Title } from '../types.ts';
import { askForIdeas, type Idea } from './ai.ts';
import { UserError } from './http.ts';
import { buildPrompt } from './prompt.ts';
import { getValue, setValue } from './store.ts';
import {
  criticScores, discover, findTitle, getDetails, keywordId, personId, recommendedFrom, tmdbConfigured,
  type Details, type Stub
} from './tmdb.ts';

/*
 * 1. Gather  AI ideas, "people also liked" and catalogue search, in parallel
 * 2. Filter  hard limits (language, type, exclusions, rating, runtime...)
 * 3. Rank    rank fusion plus fit, quality and vibe
 * 4. Pick    spread the final choices so they are not five of the same thing
 * TMDB alone is enough to answer, so the app still works when every AI is down.
 */

const SHORTLIST = 16;

/** One failed lookup should cost one candidate, never the whole request. */
async function settle<T>(jobs: Promise<T>[]): Promise<T[]> {
  const results = await Promise.allSettled(jobs);
  return results.flatMap(r => (r.status === 'fulfilled' ? [r.value] : []));
}

async function getIdeas(request: RecommendRequest, group: Preferences[]) {
  const prompt = buildPrompt(request, group);
  const key = `ideas:${createHash('sha256').update(prompt.user).digest('hex').slice(0, 32)}`;
  const cached = await getValue<{ ideas: Idea[]; engine: string }>(key).catch(() => null);
  if (cached) return cached;
  const fresh = await askForIdeas(prompt);
  if (fresh) await setValue(key, fresh, 86400).catch(() => undefined);
  return fresh;
}

async function verifyIdeas(ideas: Idea[], types: MediaType[]) {
  const found = await settle(ideas.map(async idea => {
    const wanted = types.includes(idea.type) ? [idea.type, ...types.filter(t => t !== idea.type)] : types;
    const stub = await findTitle({
      names: [idea.title, idea.englishTitle].filter(Boolean), year: idea.year, language: idea.language
    }, wanted);
    return stub && { stub, reason: idea.reason };
  }));
  return found.filter(f => f !== null);
}

async function alsoLiked(request: RecommendRequest): Promise<Stub[][]> {
  const { preferences: p, current, liked, mode } = request;
  const named = await settle(p.similarTo.slice(0, 3).map(name =>
    findTitle({ names: [name.replace(/\s*\(\d{4}\)\s*$/, '')], year: Number(name.match(/\((\d{4})\)\s*$/)?.[1]) || null }, ['movie', 'tv'])));
  const anchors = [
    ...(mode === 'similar' ? current.slice(0, 3) : []),
    ...named.filter(s => s !== null),
    ...(mode === 'different' ? [] : liked.slice(0, 2))
  ];
  return settle(anchors.slice(0, 5).map(recommendedFrom));
}

const STOPWORDS = new Set('about after again also and any are because been but can could don dont film films for from get give good great has have into just like looking love make maybe more most movie movies not nothing off one only our out over really series show shows some something story stories than that the them then there they thing think this too under very want watch what when where which while who will with without would you your'.split(' '));

/** Words and word pairs from the description that TMDB knows as plot keywords. */
export function phrases(story: string): string[] {
  const words = story.toLowerCase().match(/[\p{L}\p{N}-]{3,}/gu)?.filter(w => !STOPWORDS.has(w)) ?? [];
  const pairs = words.slice(0, -1).map((w, i) => `${w} ${words[i + 1]}`);
  return [...new Set([...pairs.slice(0, 5), ...words.slice(0, 7)])];
}

async function searchCatalogue(p: Preferences, type: MediaType, looseYears: boolean): Promise<Stub[]> {
  const [plot, genreKeywords, people] = await Promise.all([
    settle(phrases(p.story).map(keywordId)),
    settle(keywordGenres(p.genres, type).map(keywordId)),
    type === 'movie' ? settle(p.people.slice(0, 3).map(personId)) : []
  ]);
  const ids = (list: (number | null)[]) => [...new Set(list.filter(n => n !== null))].join('|');
  const slack = looseYears ? 2 : 0;
  const date = type === 'movie' ? 'primary_release_date' : 'first_air_date';
  const today = new Date().toISOString().slice(0, 10);
  const until = p.yearTo ? `${p.yearTo + slack}-12-31` : today;
  const sort = p.vibe === 'crowd'
    ? { sort_by: 'vote_count.desc', 'vote_count.gte': 50 }
    : p.vibe === 'acclaimed'
      ? { sort_by: 'vote_average.desc', 'vote_count.gte': p.languages.length && !p.languages.includes('en') ? 200 : 800 }
      : { sort_by: 'vote_average.desc', 'vote_count.gte': 60, 'vote_count.lte': 1500 };
  const base = {
    ...sort,
    with_original_language: p.languages.join('|'),
    [`${date}.gte`]: p.yearFrom ? `${p.yearFrom - slack}-01-01` : undefined,
    [`${date}.lte`]: until < today ? until : today,
    'vote_average.gte': p.minRating ?? undefined,
    'with_runtime.lte': p.maxRuntime ?? undefined,
    ...(p.services.length && { watch_region: p.region, with_watch_providers: p.services.join('|') })
  };
  const genres = genreIds(p.genres, type).join('|'), genreWords = ids(genreKeywords);
  const queries = [];
  if (ids(plot)) queries.push({ ...base, with_genres: genres, with_keywords: ids(plot) });
  if (ids(people)) queries.push({ ...base, with_people: ids(people) });
  if (genreWords) queries.push({ ...base, with_keywords: genreWords });
  if (genres || !queries.length) queries.push({ ...base, with_genres: genres });
  return (await settle(queries.map(q => discover(type, q)))).flat();
}

/** Share of a person's requested genres this title covers; two matches count as full marks. */
function genreFit(genres: string[], stub: Stub): number {
  if (!genres.length) return 1;
  const has = new Set(stub.genres);
  const checkable = genres.filter(g => genreIds([g], stub.type).length > 0);
  if (!checkable.length) return 0.5;
  const names: Record<string, string> = stub.type === 'tv'
    ? { Action: 'Action & Adventure', Adventure: 'Action & Adventure', 'Sci-Fi': 'Sci-Fi & Fantasy', Fantasy: 'Sci-Fi & Fantasy' } : {};
  const hits = checkable.filter(g => has.has(names[g] ?? g)).length;
  return Math.min(1, hits / Math.min(2, checkable.length));
}

function allowed(stub: Stub, p: Preferences, blocked: Set<string>, slack: number): boolean {
  return !blocked.has(stub.key)
    && p.types.includes(stub.type)
    && (!p.languages.length || p.languages.includes(stub.language))
    && (!p.yearFrom || (stub.year !== null && stub.year >= p.yearFrom - slack))
    && (!p.yearTo || (stub.year !== null && stub.year <= p.yearTo + slack))
    && !!stub.releaseDate && stub.releaseDate <= new Date().toISOString().slice(0, 10);
}

export async function recommend(request: RecommendRequest, options: { count?: number; group?: Preferences[] } = {}): Promise<RecommendResponse> {
  if (!tmdbConfigured()) throw new UserError('The movie database is not connected yet (TMDB_API_KEY is missing).', 503);
  const { preferences: p } = request;
  const { count = 5, group = [] } = options;
  const people = group.length ? group : [p];
  const blocked = new Set([...request.exclude, ...request.current.map(titleKey), ...request.disliked.map(titleKey)]);

  const search = (loose: boolean) => settle(p.types.map(type => searchCatalogue(p, type, loose)));
  // The AI is the slow part, so everything that does not depend on it runs alongside.
  const [ai, liked, strict] = await Promise.all([
    getIdeas(request, group).then(async reply => ({
      engine: reply?.engine ?? null,
      picks: reply ? await verifyIdeas(reply.ideas, p.types) : []
    })),
    alsoLiked(request),
    search(false)
  ]);

  const reasons = new Map(ai.picks.map(({ stub, reason }) => [stub.key, reason]));
  const notes: string[] = [];
  let ranked: { stub: Stub; details: Details; score: number; imdb: number | null; rt: string | null }[] = [];

  const hasYears = !!(p.yearFrom || p.yearTo);
  for (const slack of hasYears ? [0, 2] : [0]) {
    const catalogue = slack ? await search(true) : strict;
    const sources = [
      { weight: 1, list: ai.picks.map(x => x.stub) },
      ...liked.map(list => ({ weight: 0.5, list })),
      ...catalogue.map(list => ({ weight: 0.35, list }))
    ].map(({ weight, list }) => {
      const unique = new Map(list.filter(s => allowed(s, p, blocked, slack)).map(s => [s.key, s]));
      return { weight, list: [...unique.values()] };
    });
    const pool = new Map(sources.flatMap(s => s.list).map(s => [s.key, s]));
    const fused = fuseRanks(sources.map(s => ({ weight: s.weight, keys: s.list.map(x => x.key) })));

    const early = (s: Stub) =>
      0.55 * (fused.get(s.key) ?? 0)
      + 0.2 * groupFit(people.map(x => genreFit(x.genres, s)))
      + 0.1 * qualityScore(s.rating, s.votes)
      + 0.15 * vibeScore(p.vibe, s.rating, s.votes);

    // Details cost a request each, so only the shortlist gets them.
    const shortlist = [...pool.values()].sort((a, b) => early(b) - early(a)).slice(0, SHORTLIST);
    const detailed = await settle(shortlist.map(async stub => {
      const details = await getDetails(stub, p.region);
      const scores = p.minRating ? await criticScores(details.imdbId) : { imdb: null, rt: null };
      const names = [...details.cast, ...details.crew, details.director].filter(Boolean);
      const featured = p.people.filter(want => names.some(n => similarity(want, n) > 0.85)).length;
      const onServices = details.watch.some(w => w.kind !== 'rent' && p.services.includes(w.id));
      const score = early(stub)
        + (p.people.length ? 0.15 * Math.min(1, featured) : 0)
        + (onServices ? 0.2 : 0);
      return { stub: { ...stub, director: details.director, cast: details.cast.slice(0, 5) }, details, score, ...scores };
    }));
    ranked = detailed.filter(({ stub, details, imdb }) =>
      (p.mature || !details.adultsOnly)
      && (!p.maxRuntime || !details.runtime || details.runtime <= p.maxRuntime)
      && (!p.minRating || (imdb ?? stub.rating) >= p.minRating));
    if (ranked.length >= count) break;
    if (slack && ranked.length) notes.push('Few titles matched those years exactly, so I looked up to two years either side.');
  }

  if (!ranked.length) {
    throw new UserError('Nothing matched all of that. Try removing a language, widening the years or lowering the rating.', 404);
  }

  const max = Math.max(...ranked.map(r => r.score));
  const byKey = new Map(ranked.map(r => [r.stub.key, r]));
  const chosen = diversify(ranked.map(r => r.stub), s => byKey.get(s.key)!.score / max, count);

  const results = await Promise.all(chosen.map(async (stub): Promise<Title> => {
    const { details, ...known } = byKey.get(stub.key)!;
    const scores = known.imdb || known.rt ? known : await criticScores(details.imdbId);
    const onYourServices = details.watch.some(w => w.kind !== 'rent' && p.services.includes(w.id));
    return {
      id: stub.id, type: stub.type, key: stub.key, title: stub.title, year: stub.year,
      overview: stub.overview,
      reason: reasons.get(stub.key) ?? '',
      poster: stub.poster, releaseDate: stub.releaseDate, genres: stub.genres, language: stub.language,
      rating: stub.rating, votes: stub.votes, imdbRating: scores.imdb, rottenTomatoes: scores.rt,
      runtime: details.runtime, seasons: details.seasons, certification: details.certification,
      director: details.director, cast: details.cast.slice(0, 5), trailerUrl: details.trailerUrl,
      watch: details.watch.slice(0, 8), watchUrl: details.watchUrl, onYourServices,
      tmdbUrl: `https://www.themoviedb.org/${stub.type}/${stub.id}`,
      imdbUrl: details.imdbId ? `https://www.imdb.com/title/${details.imdbId}` : null
    };
  }));

  if (!ai.engine) notes.push('The AI wizards are resting, so these come straight from the film catalogue.');
  if (results.length < count) notes.push(`Only ${results.length} matched everything you asked for.`);
  return { results, notes, engine: ai.engine ?? 'catalogue' };
}
