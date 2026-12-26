'use client';

import { useSyncExternalStore } from 'react';
import { titleKey, type Preferences, type Title, type TitleRef } from './types.ts';

/**
 * Taste memory lives in this browser only: no account, no database and nothing
 * to leak. It steers recommendations and keeps seen titles from coming back.
 */
export type ListName = 'liked' | 'disliked' | 'seen' | 'watchlist';
export interface SavedTitle extends TitleRef { poster: string | null; url: string }
type Taste = Record<ListName, SavedTitle[]>;

const KEY = 'watchwizards:taste';
const HOME = 'watchwizards:home';
const EMPTY: Taste = { liked: [], disliked: [], seen: [], watchlist: [] };
const LIMIT = 300;

let cache: Taste | null = null;
const listeners = new Set<() => void>();

function read(): Taste {
  if (cache) return cache;
  cache = EMPTY;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Taste>;
    cache = Object.fromEntries((Object.keys(EMPTY) as ListName[])
      .map(name => [name, Array.isArray(saved[name]) ? saved[name] : []])) as unknown as Taste;
  } catch { /* storage blocked or damaged: start fresh */ }
  return cache;
}

function write(next: Taste) {
  cache = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* keep it for this visit */ }
  listeners.forEach(l => l());
}

function subscribe(listener: () => void) {
  const fromOtherTab = (e: StorageEvent) => { if (e.key === KEY) { cache = null; listener(); } };
  listeners.add(listener);
  window.addEventListener('storage', fromOtherTab);
  return () => { listeners.delete(listener); window.removeEventListener('storage', fromOtherTab); };
}

export const useTaste = () => useSyncExternalStore(subscribe, read, () => EMPTY);

export function toggle(list: ListName, t: Pick<Title, 'id' | 'type' | 'title' | 'year' | 'poster' | 'tmdbUrl'>) {
  const taste = read(), key = titleKey(t);
  const without = (name: ListName) => taste[name].filter(x => titleKey(x) !== key);
  const had = taste[list].length !== without(list).length;
  const saved: SavedTitle = { id: t.id, type: t.type, title: t.title, year: t.year, poster: t.poster, url: t.tmdbUrl };
  const next = { ...taste, [list]: had ? without(list) : [saved, ...without(list)].slice(0, LIMIT) };
  // Loving and disliking the same title makes no sense
  if (!had && list === 'liked') next.disliked = without('disliked');
  if (!had && list === 'disliked') next.liked = without('liked');
  if (!had && list === 'seen') next.watchlist = without('watchlist');
  write(next);
}

const ref = ({ id, type, title, year }: TitleRef): TitleRef => ({ id, type, title, year });

/** What the server needs to personalise a request. */
export function tasteForRequest() {
  const t = read();
  return {
    liked: t.liked.slice(0, 12).map(ref),
    disliked: t.disliked.slice(0, 12).map(ref),
    exclude: [...t.disliked, ...t.seen, ...t.liked].map(titleKey)
  };
}

/** Region and subscriptions rarely change, so they are remembered. */
export function loadHome(): Pick<Preferences, 'region' | 'services'> | null {
  try { return JSON.parse(localStorage.getItem(HOME) ?? 'null'); } catch { return null; }
}
export function saveHome(region: string, services: number[]) {
  try { localStorage.setItem(HOME, JSON.stringify({ region, services })); } catch { /* optional */ }
}
