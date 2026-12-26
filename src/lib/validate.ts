import { DEFAULT_PREFERENCES, GENRES, LANGUAGES, REGIONS } from './catalog.ts';
import type { MediaType, Mode, Preferences, RecommendRequest, TitleRef, Vibe } from './types.ts';

// Everything here is untrusted browser input that ends up in a prompt or a URL.

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? v as Raw : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const text = (v: unknown, max: number) =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '';
const texts = (v: unknown, max: number, each: number) =>
  arr(v).map(x => text(x, each)).filter(Boolean).slice(0, max);
const num = (v: unknown, min: number, max: number) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
};
const isType = (v: unknown): v is MediaType => v === 'movie' || v === 'tv';

export function parsePreferences(input: unknown): Preferences {
  const p = obj(input);
  const types = arr(p.types).filter(isType);
  const latest = new Date().getFullYear() + 1;
  let yearFrom = num(p.yearFrom, 1890, latest), yearTo = num(p.yearTo, 1890, latest);
  if (yearFrom && yearTo && yearFrom > yearTo) [yearFrom, yearTo] = [yearTo, yearFrom];
  const vibe = (['crowd', 'acclaimed', 'gems'] as Vibe[]).find(v => v === p.vibe);
  return {
    types: types.length ? [...new Set(types)] : DEFAULT_PREFERENCES.types,
    languages: texts(p.languages, 16, 2).filter(l => Object.hasOwn(LANGUAGES, l)),
    genres: texts(p.genres, 16, 20).filter(g => Object.hasOwn(GENRES, g)),
    story: text(p.story, 600),
    similarTo: texts(p.similarTo, 5, 100),
    people: texts(p.people, 5, 80),
    yearFrom, yearTo,
    minRating: num(p.minRating, 0, 9.5) || null,
    maxRuntime: num(p.maxRuntime, 20, 400),
    mature: p.mature === true,
    vibe: vibe ?? 'crowd',
    region: typeof p.region === 'string' && Object.hasOwn(REGIONS, p.region) ? p.region : 'US',
    services: arr(p.services).filter((n): n is number => Number.isInteger(n) && (n as number) > 0).slice(0, 30)
  };
}

function parseRefs(v: unknown, max: number): TitleRef[] {
  return arr(v).map(obj).flatMap(t => {
    const title = text(t.title, 120);
    return isType(t.type) && Number.isInteger(t.id) && title
      ? [{ id: t.id as number, type: t.type, title, year: num(t.year, 1870, 2100) }] : [];
  }).slice(0, max);
}

export function parseRequest(input: unknown): RecommendRequest {
  const r = obj(input);
  const mode = (['similar', 'different'] as Mode[]).find(m => m === r.mode) ?? 'fresh';
  return {
    preferences: parsePreferences(r.preferences),
    mode,
    current: parseRefs(r.current, 5),
    liked: parseRefs(r.liked, 12),
    disliked: parseRefs(r.disliked, 12),
    exclude: texts(r.exclude, 500, 20).filter(k => /^(movie|tv):\d+$/.test(k))
  };
}
