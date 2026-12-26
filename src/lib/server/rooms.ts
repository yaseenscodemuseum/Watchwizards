import { randomInt, randomUUID } from 'node:crypto';
import { DEFAULT_PREFERENCES } from '../catalog.ts';
import { tallyVotes } from '../ranking.ts';
import type { Preferences, RoomView, Title } from '../types.ts';
import { parsePreferences, text } from '../validate.ts';
import { UserError } from './http.ts';
import { recommend } from './recommend.ts';
import { claimField, getFields, isShared, removeFields, setFields } from './store.ts';

/*
 * A room is one hash. Each member writes only their own fields, so simultaneous
 * saves cannot clash. The member token is a secret: it is never sent to others,
 * and votes are only ever shown as totals.
 */

const TTL = 2 * 60 * 60;
const MAX_MEMBERS = 10;
const DECK_SIZE = 6;
const LOCK_MS = 75_000;
// No 0/O, 1/I/L: codes get read out loud across a sofa
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

interface Meta { host: string }
interface Member { name: string; joined: number; preferences: Preferences | null }
interface Deck { results: Title[]; notes: string[] }
type Votes = Record<string, number>;
type Fields = Record<string, unknown>;

const roomKey = (code: string) => `room:${code}`;
const tokenOk = (t: unknown): t is string => typeof t === 'string' && /^[0-9a-f-]{36}$/.test(t);

export const roomsAvailable = () => isShared() || !process.env.VERCEL;

function pick<T>(fields: Fields, prefix: string): [string, T][] {
  return Object.entries(fields).filter(([f]) => f.startsWith(prefix))
    .map(([f, v]) => [f.slice(prefix.length), v as T]);
}

/** One field per vote, so quick taps on several titles cannot overwrite each other. */
const voteField = (token: string, key: string) => `v:${token}|${key}`;

function ballots(fields: Fields): Map<string, Votes> {
  const all = new Map<string, Votes>();
  for (const [id, value] of pick<number>(fields, 'v:')) {
    const [token, key] = id.split('|');
    all.set(token, { ...all.get(token), [key]: value });
  }
  return all;
}

/** A lock outlives its request only if the server died mid-way, so let it expire. */
const choosing = (fields: Fields) => typeof fields.lock === 'number' && Date.now() - fields.lock < LOCK_MS;

async function load(code: string): Promise<Fields> {
  if (!/^[A-Z0-9]{6}$/.test(code)) throw new UserError('That room code does not look right.', 404);
  const fields = await getFields(roomKey(code));
  if (!fields?.meta) throw new UserError('That room has closed or never existed.', 404);
  return fields;
}

export async function createRoom(name: unknown) {
  if (!roomsAvailable()) {
    throw new UserError('Group nights need a shared store on this host. Add the free Upstash Redis keys to turn them on.', 503);
  }
  const code = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  if (await getFields(roomKey(code))) return createRoom(name);
  const token = randomUUID();
  const member: Member = { name: text(name, 24) || 'Host', joined: Date.now(), preferences: null };
  await setFields(roomKey(code), { meta: { host: token } satisfies Meta, [`m:${token}`]: member }, TTL);
  return { code, token };
}

export async function joinRoom(code: string, name: unknown) {
  const fields = await load(code);
  const members = pick<Member>(fields, 'm:');
  if (choosing(fields) || fields.deck) throw new UserError('This group has already started. Ask the host for a new room.', 409);
  if (members.length >= MAX_MEMBERS) throw new UserError('This room is full.', 409);
  const token = randomUUID();
  const member: Member = { name: text(name, 24) || `Wizard ${members.length + 1}`, joined: Date.now(), preferences: null };
  await setFields(roomKey(code), { [`m:${token}`]: member }, TTL);
  return { code, token };
}

export function viewRoom(code: string, fields: Fields, token: string): RoomView {
  const meta = fields.meta as Meta;
  const members = pick<Member>(fields, 'm:').sort((a, b) => a[1].joined - b[1].joined);
  if (!members.some(([t]) => t === token)) throw new UserError('You are not in this room any more.', 403);
  const deck = fields.deck as Deck | undefined;
  const votes = ballots(fields);
  const keys = deck?.results.map(t => t.key) ?? [];
  const finished = (t: string) => keys.length > 0 && keys.every(k => votes.get(t)?.[k] !== undefined);
  const done = keys.length > 0 && (!!fields.closed || members.every(([t]) => finished(t)));
  return {
    code,
    phase: done ? 'done' : deck ? 'voting' : choosing(fields) ? 'choosing' : 'lobby',
    members: members.map(([t, m]) => ({
      name: m.name, ready: !!m.preferences, voted: finished(t), host: t === meta.host, you: t === token
    })),
    isHost: token === meta.host,
    deck: deck?.results ?? [],
    notes: deck?.notes ?? [],
    myVotes: votes.get(token) ?? {},
    tally: done ? tallyVotes(keys, members.map(([t]) => votes.get(t) ?? {})) : null,
    error: (fields.error as string) || null
  };
}

/** One set of limits everybody can live with. */
export function mergePreferences(all: Preferences[]): Preferences {
  const union = <T>(f: (p: Preferences) => T[]) => [...new Set(all.flatMap(f))];
  // Shared choices win. If nothing overlaps, allow everything somebody asked for.
  const common = <T>(f: (p: Preferences) => T[]) => {
    const lists = all.map(f).filter(l => l.length);
    const shared = (lists[0] ?? []).filter(x => lists.every(l => l.includes(x)));
    return shared.length ? shared : union(f);
  };
  const numbers = (f: (p: Preferences) => number | null) => all.map(f).filter((n): n is number => n !== null);
  const smallest = (list: number[]) => (list.length ? Math.min(...list) : null);
  const largest = (list: number[]) => (list.length ? Math.max(...list) : null);
  let yearFrom = largest(numbers(p => p.yearFrom)), yearTo = smallest(numbers(p => p.yearTo));
  // "After 2010" and "before 2000" cannot both hold, so neither is imposed
  if (yearFrom && yearTo && yearFrom > yearTo) yearFrom = yearTo = null;
  const vibes = all.map(p => p.vibe);
  const count = (v: string) => vibes.filter(x => x === v).length;
  return {
    ...DEFAULT_PREFERENCES,
    types: common(p => p.types),
    languages: common(p => p.languages),
    genres: union(p => p.genres),
    story: all.map(p => p.story).filter(Boolean).join('. ').slice(0, 600),
    similarTo: all.flatMap(p => p.similarTo.slice(0, 1)).slice(0, 5),
    people: union(p => p.people).slice(0, 5),
    yearFrom, yearTo,
    minRating: largest(numbers(p => p.minRating)),
    maxRuntime: smallest(numbers(p => p.maxRuntime)),
    // One person opting out is enough
    mature: all.every(p => p.mature),
    vibe: [...vibes].sort((a, b) => count(b) - count(a))[0],
    region: all[0].region,
    // The host's services: it is their screen
    services: all[0].services
  };
}

async function startRoom(code: string, fields: Fields, host: string) {
  const members = pick<Member>(fields, 'm:');
  const ready = members.filter(([, m]) => m.preferences)
    .sort(([a], [b]) => Number(b === host) - Number(a === host))
    .map(([, m]) => m.preferences!);
  if (!ready.length) throw new UserError('Nobody has shared their tastes yet.', 409);
  if (fields.deck) return;
  if (fields.lock && !choosing(fields)) await removeFields(roomKey(code), ['lock']);
  // Two quick taps must not pay for two AI calls
  if (!await claimField(roomKey(code), 'lock', Date.now())) return;
  try {
    await removeFields(roomKey(code), ['error']);
    const response = await recommend({
      preferences: mergePreferences(ready), mode: 'fresh', current: [], liked: [], disliked: [], exclude: []
    }, { count: DECK_SIZE, group: ready });
    await setFields(roomKey(code), { deck: { results: response.results, notes: response.notes } satisfies Deck }, TTL);
  } catch (error) {
    const message = error instanceof UserError ? error.message : 'The spell fizzled. Please try again.';
    if (!(error instanceof UserError)) console.error(error);
    await setFields(roomKey(code), { error: message }, TTL);
    await removeFields(roomKey(code), ['lock']);
  }
}

export async function actOnRoom(code: string, token: unknown, body: Record<string, unknown>): Promise<RoomView> {
  if (!tokenOk(token)) throw new UserError('You are not in this room.', 403);
  const fields = await load(code);
  const me = fields[`m:${token}`] as Member | undefined;
  if (!me) throw new UserError('You are not in this room any more.', 403);
  const isHost = (fields.meta as Meta).host === token;
  const hostOnly = () => { if (!isHost) throw new UserError('Only the host can do that.', 403); };

  switch (body.action) {
    case 'ready':
      if (choosing(fields) || fields.deck) throw new UserError('The choosing has already begun.', 409);
      await setFields(roomKey(code), { [`m:${token}`]: { ...me, preferences: parsePreferences(body.preferences) } }, TTL);
      break;
    case 'start':
      hostOnly();
      await startRoom(code, fields, token);
      break;
    case 'vote': {
      const deck = fields.deck as Deck | undefined;
      const value = Number(body.value);
      if (!deck?.results.some(t => t.key === body.key) || ![0, 1, 2].includes(value)) throw new UserError('That vote did not count.');
      if (fields.closed) throw new UserError('Voting has closed.', 409);
      await setFields(roomKey(code), { [voteField(token, String(body.key))]: value }, TTL);
      break;
    }
    case 'close':
      hostOnly();
      if (!fields.deck) throw new UserError('There is nothing to count yet.', 409);
      await setFields(roomKey(code), { closed: true }, TTL);
      break;
    case 'leave':
      if (isHost) throw new UserError('The host has to stay until the end.', 409);
      await removeFields(roomKey(code), Object.keys(fields).filter(f => f === `m:${token}` || f.startsWith(voteField(token, ''))));
      throw new UserError('You left the room.', 410);
    default:
      throw new UserError('Unknown action.');
  }
  return viewRoom(code, await load(code), token);
}

export async function readRoom(code: string, token: unknown): Promise<RoomView> {
  if (!tokenOk(token)) throw new UserError('You are not in this room.', 403);
  return viewRoom(code, await load(code), token);
}

