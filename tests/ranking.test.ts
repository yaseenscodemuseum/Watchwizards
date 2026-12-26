import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bayesianRating, bestMatch, diversify, fuseRanks, groupFit, levenshtein, normalizeTitle, similarity, tallyVotes, vibeScore } from '../src/lib/ranking.ts';
import { parseRequest } from '../src/lib/validate.ts';
import { parseIdeas } from '../src/lib/server/ai.ts';

const film = (title: string, year: number, extra = {}) => ({ names: [title], year, language: 'en', votes: 100, ...extra });

test('titles compare across accents, punctuation and scripts', () => {
  assert.equal(similarity('Amélie', 'AMELIE'), 1);
  assert.equal(similarity('Fast & Furious', 'Fast and Furious'), 1);
  assert.equal(similarity('WALL·E', 'wall e'), 1);
  assert.equal(normalizeTitle('기생충'), '기생충');
  assert.equal(normalizeTitle('ドラえもん'), 'ドラえもん');
  assert.equal(levenshtein('kitten', 'sitting'), 3);
  assert.equal(levenshtein('', 'abc'), 3);
});

test('a remake is not mistaken for the original', () => {
  const both = [film('The Thing', 2011, { votes: 9000 }), film('The Thing', 1982)];
  assert.equal(bestMatch({ names: ['The Thing'], year: 1982 }, both)?.year, 1982);
  assert.equal(bestMatch({ names: ['The Thing'], year: 1951 }, both), null);
});

test('a matching year cannot rescue a different title', () => {
  // The previous matcher added 0.2 for the year and accepted pairs like this one
  assert.equal(bestMatch({ names: ['The Lost City'], year: 2022 }, [film('The Lost King', 2022)]), null);
  assert.ok(bestMatch({ names: ['Spiderman: No Way Home'], year: 2021 }, [film('Spider-Man: No Way Home', 2021)]));
});

test('agreement between sources beats a single first place', () => {
  const scores = fuseRanks([{ weight: 1, keys: ['a', 'b'] }, { weight: 1, keys: ['c', 'b'] }]);
  assert.equal([...scores].sort((x, y) => y[1] - x[1])[0][0], 'b');
  assert.equal(scores.get('b'), 1);
  assert.equal(fuseRanks([]).size, 0);
});

test('a handful of perfect votes does not outrank a proven title', () => {
  assert.ok(bayesianRating(9.9, 3) < bayesianRating(8.1, 4000));
  assert.ok(vibeScore('gems', 7.8, 900) > vibeScore('gems', 7.8, 30000));
  assert.ok(vibeScore('gems', 7.8, 900) > vibeScore('gems', 4.5, 900));
  assert.ok(vibeScore('crowd', 7, 30000) > vibeScore('crowd', 7, 200));
});

test('group fit protects the least happy person', () => {
  assert.ok(groupFit([0.7, 0.7, 0.7]) > groupFit([1, 1, 0.1]));
});

test('diversify avoids five of the same thing', () => {
  const item = (key: string, genres: string[], director: string) =>
    ({ key, type: 'movie' as const, genres, language: 'en', year: 2010, director });
  const items = [item('n1', ['SciFi'], 'Nolan'), item('n2', ['SciFi'], 'Nolan'), item('c', ['Comedy'], 'Other')];
  const score: Record<string, number> = { n1: 1, n2: 0.95, c: 0.8 };
  assert.deepEqual(diversify(items, i => score[i.key], 2).map(i => i.key), ['n1', 'c']);
  assert.equal(diversify(items, i => score[i.key], 9).length, 3);
});

test('a vetoed title never wins the vote', () => {
  const tally = tallyVotes(['a', 'b', 'c'], [{ a: 2, b: 1, c: 0 }, { a: 2, b: 1, c: 0 }, { a: 0, b: 1 }]);
  assert.deepEqual(tally.map(t => t.key), ['b', 'a', 'c']);
});

test('browser input is bounded and cleaned', () => {
  const r = parseRequest({
    mode: 'nonsense', exclude: ['movie:1', 'tv:abc', 5],
    liked: [{ id: 1, type: 'movie', title: 'x'.repeat(999), year: 2000 }, { id: 'no' }],
    preferences: { types: ['hack'], genres: ['Drama', '<script>'], languages: ['ko', 'xx'], story: 'a\u0000b'.repeat(999), yearFrom: 2020, yearTo: 1990, minRating: '', region: '__proto__', services: [8, -1, 'x'] }
  });
  assert.equal(r.mode, 'fresh');
  assert.deepEqual(r.exclude, ['movie:1']);
  assert.equal(r.liked[0].title.length, 120);
  assert.deepEqual(r.preferences.types, ['movie']);
  assert.deepEqual(r.preferences.genres, ['Drama']);
  assert.deepEqual(r.preferences.languages, ['ko']);
  assert.equal(r.preferences.story.length, 600);
  assert.deepEqual([r.preferences.yearFrom, r.preferences.yearTo], [1990, 2020]);
  assert.equal(r.preferences.minRating, null);
  assert.equal(r.preferences.region, 'US');
  assert.deepEqual(r.preferences.services, [8]);
  for (const bad of [null, 'x', [], 3]) assert.equal(parseRequest(bad).mode, 'fresh');
});

test('AI replies are parsed defensively', () => {
  const ok = '{"picks":[{"title":"Heat","year":"1995 (US)","type":"movie"},{"title":"Heat","year":1995},{"nope":1}]}';
  const ideas = parseIdeas('Sure!\n```json\n' + ok + '\n```');
  assert.equal(ideas.length, 1);
  assert.equal(ideas[0].year, 1995);
  assert.throws(() => parseIdeas('I cannot help'));
  assert.throws(() => parseIdeas('{"picks":[]}'));
});
