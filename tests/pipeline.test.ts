import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { DEFAULT_PREFERENCES } from '../src/lib/catalog.ts';
import type { Preferences, RecommendRequest } from '../src/lib/types.ts';
import { phrases, recommend } from '../src/lib/server/recommend.ts';
import { actOnRoom, createRoom, joinRoom, mergePreferences, readRoom } from '../src/lib/server/rooms.ts';
import { rateLimit } from '../src/lib/server/rate-limit.ts';
import { startMock, type Mock } from './mock-server.ts';

let mock: Mock;
let salt = 0;
before(async () => {
  mock = await startMock();
  for (const name of ['UPSTASH_REDIS_REST_URL', 'KV_REST_API_URL', 'GEMINI_API_KEY', 'OPENROUTER_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'OMDB_API_KEY', 'AI_ORDER', 'VERCEL']) delete process.env[name];
  Object.assign(process.env, { TMDB_API_KEY: 'test', TMDB_BASE_URL: mock.url, CUSTOM_AI_URL: mock.url, CUSTOM_AI_MODEL: 'mock' });
});
after(() => mock.close());
beforeEach(() => { mock.ai.length = 0; mock.calls.length = 0; mock.aiStatus = 200; mock.tmdbDown = false; });

const ask = (preferences: Partial<Preferences> = {}, rest: Partial<RecommendRequest> = {}): RecommendRequest => ({
  // A unique story keeps tests from sharing cached AI ideas
  preferences: { ...DEFAULT_PREFERENCES, story: `mood ${salt++}`, ...preferences },
  mode: 'fresh', current: [], liked: [], disliked: [], exclude: [], ...rest
});

test('returns five verified, enriched titles and drops invented ones', async () => {
  const { results, engine } = await recommend(ask({ services: [8] }));
  assert.equal(engine, 'custom');
  assert.equal(results.length, 5);
  assert.equal(new Set(results.map(r => r.key)).size, 5);
  assert.ok(!results.some(r => r.title.includes('Does Not Exist')));
  const parasite = results.find(r => r.title === 'Parasite');
  assert.equal(parasite?.year, 2019);
  assert.ok(parasite?.reason && parasite.trailerUrl && parasite.imdbUrl && parasite.onYourServices);
});

test('hard limits hold for every result', async () => {
  const { results } = await recommend(ask({ languages: ['en'], maxRuntime: 135 }, { exclude: ['movie:3'] }));
  assert.ok(results.length > 0);
  for (const r of results) {
    assert.equal(r.language, 'en');
    assert.ok(!r.runtime || r.runtime <= 135);
    assert.notEqual(r.key, 'movie:3');
  }
});

test('adults-only titles need the opt-in', async () => {
  const titles = async (mature: boolean) =>
    (await recommend(ask({ languages: ['ko'], mature }))).results.map(r => r.title);
  assert.ok(!(await titles(false)).includes('The Handmaiden'));
  assert.ok((await titles(true)).includes('The Handmaiden'));
});

test('narrow years widen a little and say so', async () => {
  const { results, notes } = await recommend(ask({ yearFrom: 2015, yearTo: 2015 }));
  assert.ok(results.every(r => r.year! >= 2013 && r.year! <= 2017));
  assert.ok(notes.some(n => n.includes('two years')));
});

test('series carry an IMDb link, creator and season count', async () => {
  const { results } = await recommend(ask({ types: ['tv'] }));
  const show = results.find(r => r.title === 'Dark')!;
  assert.ok(show.imdbUrl && show.seasons === 3 && show.director);
});

test('TMDB content is never sent to the AI', async () => {
  const { results } = await recommend(ask());
  const current = results.map(({ id, type, title, year }) => ({ id, type, title, year }));
  const next = await recommend(ask({}, { mode: 'similar', current }));
  assert.equal(mock.ai.length, 2);
  assert.ok(mock.ai.every(b => !b.includes('TMDB-SYNOPSIS')));
  assert.ok(mock.ai[1].includes(current[0].title));
  assert.ok(!next.results.some(r => results.some(x => x.key === r.key)));
});

test('the same question is answered from cache', async () => {
  const request = ask();
  await recommend(request);
  await recommend(request);
  assert.equal(mock.ai.length, 1);
});

test('an unmatched wish is explained; a missing key is reported', async () => {
  await assert.rejects(recommend(ask({ languages: ['ta'] })), /Nothing matched/);
  delete process.env.TMDB_API_KEY;
  await assert.rejects(recommend(ask()), /TMDB_API_KEY/);
  process.env.TMDB_API_KEY = 'test';
});

test('phrases keeps meaningful words', () => {
  assert.deepEqual(phrases('I want a movie about time travel'), ['time travel', 'time', 'travel']);
});

test('group limits respect everyone', () => {
  const p = (x: Partial<Preferences>) => ({ ...DEFAULT_PREFERENCES, ...x });
  const merged = mergePreferences([
    p({ languages: ['en', 'ko'], genres: ['Drama'], maxRuntime: 150, mature: true, yearFrom: 2010 }),
    p({ languages: ['ko'], genres: ['Comedy'], maxRuntime: 120, yearTo: 2000 })
  ]);
  assert.deepEqual(merged.languages, ['ko']);
  assert.deepEqual(merged.genres, ['Drama', 'Comedy']);
  assert.equal(merged.maxRuntime, 120);
  assert.equal(merged.mature, false);
  // 2010 onwards and up to 2000 cannot both hold, so neither is imposed
  assert.deepEqual([merged.yearFrom, merged.yearTo], [null, null]);
});

test('a full group night: join, choose, vote privately, result', async () => {
  const host = await createRoom('Yas');
  const guest = await joinRoom(host.code, 'Sam');
  await assert.rejects(readRoom(host.code, '00000000-0000-0000-0000-000000000000'), /not in this room/);
  await assert.rejects(actOnRoom(host.code, guest.token, { action: 'start' }), /Only the host/);
  await assert.rejects(actOnRoom(host.code, host.token, { action: 'start' }), /Nobody has shared/);
  await actOnRoom(host.code, host.token, { action: 'ready', preferences: { genres: ['Thriller'], story: 'tense' } });
  await actOnRoom(host.code, guest.token, { action: 'ready', preferences: { genres: ['Comedy'], story: 'light' } });
  const [a, b] = await Promise.all([1, 2].map(() => actOnRoom(host.code, host.token, { action: 'start' })));
  assert.equal(mock.ai.length, 1, 'a double tap pays for one AI call');
  const room = a.phase === 'voting' ? a : b;
  assert.equal(room.phase, 'voting');
  await assert.rejects(joinRoom(host.code, 'Late'), /already started/);
  const keys = room.deck.map(t => t.key);
  await Promise.all(keys.map((key, i) => actOnRoom(host.code, host.token, { action: 'vote', key, value: i ? 1 : 2 })));
  const midway = await readRoom(host.code, guest.token);
  assert.equal(midway.tally, null);
  assert.ok(!JSON.stringify(midway).includes(host.token), 'the host secret must not leak');
  assert.deepEqual(midway.myVotes, {});
  for (const key of keys) await actOnRoom(host.code, guest.token, { action: 'vote', key, value: 2 });
  const end = await readRoom(host.code, guest.token);
  assert.equal(end.phase, 'done');
  assert.equal(end.tally![0].key, keys[0]);
});

test('rate limiting is per visitor', async () => {
  const from = (ip: string) => new Request('http://x', { headers: { 'x-forwarded-for': ip } });
  for (let i = 0; i < 3; i++) await rateLimit(from('1.1.1.1'), 't', 3, 60);
  await assert.rejects(rateLimit(from('1.1.1.1'), 't', 3, 60), /rest/);
  await rateLimit(from('2.2.2.2'), 't', 3, 60);
});

// Last: a failing provider is then skipped for a while
test('still answers when every AI is down, then stops calling it', async () => {
  mock.aiStatus = 429;
  const { results, engine, notes } = await recommend(ask({ genres: ['Thriller'] }));
  assert.equal(engine, 'catalogue');
  assert.equal(results.length, 5);
  assert.ok(notes.some(n => n.includes('resting')));
  await recommend(ask());
  assert.equal(mock.ai.length, 1);
});
