import type { MediaType, Vibe } from './types.ts';

// Pure ranking maths: no network, no AI, so all of it is unit tested.

// ---------------------------------------------------------------- Title match

export function normalizeTitle(raw: string): string {
  return raw
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().normalize('NFC')
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();
}

/** Edit distance in O(min(a,b)) memory. */
export function levenshtein(a: string, b: string): number {
  if (a.length > b.length) [a, b] = [b, a];
  let prev = Array.from({ length: a.length + 1 }, (_, i) => i);
  for (let j = 1; j <= b.length; j++) {
    const row = [j];
    for (let i = 1; i <= a.length; i++) {
      row[i] = Math.min(row[i - 1] + 1, prev[i] + 1, prev[i - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[a.length];
}

export function similarity(a: string, b: string): number {
  const x = normalizeTitle(a), y = normalizeTitle(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
}

export interface MatchTarget { names: string[]; year: number | null; language?: string }
export interface MatchCandidate { names: string[]; year: number | null; language: string; votes: number }

/**
 * Pick the catalogue entry an AI suggestion refers to, or null. A same-named
 * film from another decade is a different film, so the year is a gate and never
 * a bonus that could rescue a weak title match.
 */
export function bestMatch<T extends MatchCandidate>(target: MatchTarget, candidates: T[]): T | null {
  let best: T | null = null, bestScore = 0;
  for (const c of candidates) {
    const sim = Math.max(0, ...target.names.flatMap(t => c.names.map(n => similarity(t, n))));
    const gap = target.year && c.year ? Math.abs(target.year - c.year) : 1;
    if (!(sim >= 0.97 ? gap <= 3 : sim >= 0.82 && gap <= 1)) continue;
    const score = sim - gap * 0.05
      + (target.language && target.language === c.language ? 0.05 : 0)
      + Math.min(0.04, Math.log10(c.votes + 1) / 100);
    if (score > bestScore) { best = c; bestScore = score; }
  }
  return best;
}

// -------------------------------------------------------------------- Scoring

/**
 * Reciprocal rank fusion: merges ranked lists whose scores are not comparable
 * (AI picks, "people also liked", catalogue search). Agreement between
 * independent sources lifts a title. Returned scores are scaled to 0..1.
 */
export function fuseRanks(lists: { weight: number; keys: string[] }[], k = 10): Map<string, number> {
  const scores = new Map<string, number>();
  for (const { weight, keys } of lists) {
    keys.forEach((key, rank) => scores.set(key, (scores.get(key) ?? 0) + weight / (k + rank + 1)));
  }
  const max = Math.max(...scores.values(), Number.EPSILON);
  for (const [key, score] of scores) scores.set(key, score / max);
  return scores;
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** Shrinks ratings with few votes toward the average, so 9.8 from 12 fans is not "the best". */
export function bayesianRating(average: number, votes: number, prior = 6.5, weight = 250): number {
  return (average * votes + prior * weight) / (votes + weight);
}

export const qualityScore = (average: number, votes: number) => clamp((bayesianRating(average, votes) - 5) / 3.5);

export function vibeScore(vibe: Vibe, average: number, votes: number): number {
  const reach = clamp((Math.log10(votes + 1) - 1) / 3.4);
  if (vibe === 'crowd') return reach;
  if (vibe === 'acclaimed') return qualityScore(average, votes);
  // A gem is good AND overlooked; obscurity alone is not a virtue.
  return (1 - reach) * qualityScore(average, Math.max(votes, 150));
}

/**
 * How well one title suits everyone. Averages alone let a majority steamroll
 * one person, so the least happy member carries extra weight.
 */
export function groupFit(scores: number[]): number {
  if (!scores.length) return 1;
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  return 0.6 * mean + 0.4 * Math.min(...scores);
}

export interface Rankable {
  key: string;
  type: MediaType;
  genres: string[];
  language: string;
  year: number | null;
  director?: string;
  cast?: string[];
}

function overlap(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const set = new Set(a);
  const shared = b.filter(x => set.has(x)).length;
  return shared / (a.length + b.length - shared);
}

function likeness(a: Rankable, b: Rankable): number {
  const decade = (y: number | null) => (y ? Math.floor(y / 10) : -1);
  return 0.5 * overlap(a.genres, b.genres)
    + 0.2 * (a.director && a.director === b.director ? 1 : 0)
    + 0.15 * (overlap(a.cast ?? [], b.cast ?? []) > 0 ? 1 : 0)
    + 0.1 * (a.language === b.language ? 1 : 0)
    + 0.05 * (decade(a.year) === decade(b.year) ? 1 : 0);
}

/**
 * Maximal marginal relevance: each pick trades its own score against how much
 * it repeats what is already chosen, so five results are five real options.
 */
export function diversify<T extends Rankable>(items: T[], score: (t: T) => number, count: number, lambda = 0.75): T[] {
  const pool = [...items], chosen: T[] = [];
  while (pool.length && chosen.length < count) {
    let bestIndex = 0, bestValue = -Infinity;
    pool.forEach((item, i) => {
      const repeat = Math.max(0, ...chosen.map(c => likeness(item, c)));
      const value = lambda * score(item) - (1 - lambda) * repeat;
      if (value > bestValue) { bestValue = value; bestIndex = i; }
    });
    chosen.push(...pool.splice(bestIndex, 1));
  }
  return chosen;
}

// --------------------------------------------------------------------- Voting

/** Votes: 2 = yes, 1 = maybe, 0 = no. Titles nobody vetoed always rank first. */
export function tallyVotes(keys: string[], ballots: Record<string, number>[]) {
  return keys.map(key => {
    const votes = ballots.map(b => b[key]).filter((v): v is number => v !== undefined);
    const count = (n: number) => votes.filter(v => v === n).length;
    return {
      key, yes: count(2), maybe: count(1), no: count(0),
      score: votes.length ? votes.reduce((a, b) => a + b, 0) / (2 * votes.length) : 0
    };
  }).sort((a, b) => Number(a.no > 0) - Number(b.no > 0) || b.score - a.score || b.yes - a.yes);
}
