import type { MediaType, Preferences, Vibe } from './types.ts';

export const LANGUAGES: Record<string, string> = {
  en: 'English', hi: 'Hindi', ko: 'Korean', ja: 'Japanese', es: 'Spanish', fr: 'French',
  de: 'German', ur: 'Urdu', it: 'Italian', zh: 'Chinese', ta: 'Tamil', te: 'Telugu',
  ml: 'Malayalam', tr: 'Turkish', ar: 'Arabic', pt: 'Portuguese'
};

export const VIBES: Record<Vibe, string> = {
  crowd: 'Crowd favorites', acclaimed: 'Critically acclaimed', gems: 'Hidden gems'
};

export const REGIONS: Record<string, string> = {
  AE: 'United Arab Emirates', AU: 'Australia', BR: 'Brazil', CA: 'Canada', DE: 'Germany',
  ES: 'Spain', FR: 'France', GB: 'United Kingdom', IN: 'India', IT: 'Italy', JP: 'Japan',
  KR: 'South Korea', MX: 'Mexico', NL: 'Netherlands', PK: 'Pakistan', SA: 'Saudi Arabia',
  SG: 'Singapore', TR: 'Turkey', US: 'United States', ZA: 'South Africa'
};

/**
 * TMDB uses different genre lists for films and series, and has no genre at all
 * for some of ours. Where an id is missing we fall back to a TMDB keyword, which
 * is resolved by name at runtime.
 */
export const GENRES: Record<string, { movie: number[]; tv: number[]; keyword?: string }> = {
  Action: { movie: [28], tv: [10759] },
  Adventure: { movie: [12], tv: [10759] },
  Animation: { movie: [16], tv: [16] },
  Comedy: { movie: [35], tv: [35] },
  Crime: { movie: [80], tv: [80] },
  Documentary: { movie: [99], tv: [99] },
  Drama: { movie: [18], tv: [18] },
  Family: { movie: [10751], tv: [10751] },
  Fantasy: { movie: [14], tv: [10765] },
  Horror: { movie: [27], tv: [], keyword: 'horror' },
  Mystery: { movie: [9648], tv: [9648] },
  Romance: { movie: [10749], tv: [], keyword: 'romance' },
  'Sci-Fi': { movie: [878], tv: [10765] },
  Sports: { movie: [], tv: [], keyword: 'sports' },
  Supernatural: { movie: [], tv: [], keyword: 'supernatural' },
  Thriller: { movie: [53], tv: [], keyword: 'thriller' }
};

export const GENRE_NAMES: Record<number, string> = {
  28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime', 99: 'Documentary',
  18: 'Drama', 10751: 'Family', 14: 'Fantasy', 36: 'History', 27: 'Horror', 10402: 'Music',
  9648: 'Mystery', 10749: 'Romance', 878: 'Sci-Fi', 10770: 'TV Movie', 53: 'Thriller',
  10752: 'War', 37: 'Western', 10759: 'Action & Adventure', 10762: 'Kids', 10763: 'News',
  10764: 'Reality', 10765: 'Sci-Fi & Fantasy', 10766: 'Soap', 10767: 'Talk', 10768: 'War & Politics'
};

export function genreIds(names: string[], type: MediaType): number[] {
  return [...new Set(names.flatMap(name => GENRES[name]?.[type] ?? []))];
}

/** Genres that TMDB cannot check by id for this media type. */
export function keywordGenres(names: string[], type: MediaType): string[] {
  return names.filter(n => GENRES[n] && !GENRES[n][type].length && GENRES[n].keyword)
    .map(n => GENRES[n].keyword!);
}

export const DEFAULT_PREFERENCES: Preferences = {
  types: ['movie'], languages: [], genres: [], story: '', similarTo: [], people: [],
  yearFrom: null, yearTo: null, minRating: null, maxRuntime: null, mature: false,
  vibe: 'crowd', region: 'US', services: []
};
