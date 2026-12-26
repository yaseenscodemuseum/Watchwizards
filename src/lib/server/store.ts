/**
 * Tiny key-value store. With Upstash Redis configured (free tier) state is
 * shared by every server instance; otherwise it lives in this process, which is
 * enough for local use or a single-container deployment.
 */
type Command = (string | number)[];
interface Entry { value: string | Map<string, string>; expires: number }

const memory: Map<string, Entry> =
  ((globalThis as { __wwStore?: Map<string, Entry> }).__wwStore ??= new Map());

const config = () => {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  return url && token ? { url, token } : null;
};

export const isShared = () => config() !== null;

async function redis(commands: Command[]): Promise<unknown[]> {
  const { url, token } = config()!;
  const response = await fetch(`${url}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
    cache: 'no-store',
    signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new Error(`Store error ${response.status}`);
  const replies = await response.json() as { result?: unknown; error?: string }[];
  const failed = replies.find(r => r.error);
  if (failed) throw new Error(`Store error: ${failed.error}`);
  return replies.map(r => r.result);
}

function live(key: string): Entry | undefined {
  const entry = memory.get(key);
  if (entry && entry.expires <= Date.now()) { memory.delete(key); return undefined; }
  return entry;
}

function put(key: string, value: Entry['value'], ttl: number) {
  if (memory.size > 2000) {
    for (const k of [...memory.keys()]) live(k);
    while (memory.size > 2000) memory.delete(memory.keys().next().value!);
  }
  memory.set(key, { value, expires: Date.now() + ttl * 1000 });
}

export async function getValue<T>(key: string): Promise<T | null> {
  const raw = config() ? (await redis([['GET', key]]))[0] : live(key)?.value;
  return typeof raw === 'string' ? JSON.parse(raw) as T : null;
}

export async function setValue(key: string, value: unknown, ttl: number): Promise<void> {
  const raw = JSON.stringify(value);
  if (config()) await redis([['SET', key, raw, 'EX', ttl]]);
  else put(key, raw, ttl);
}

/** Adds one and returns the new count; the window starts at the first hit. */
export async function increment(key: string, ttl: number): Promise<number> {
  if (config()) return Number((await redis([['SET', key, 0, 'EX', ttl, 'NX'], ['INCR', key]]))[1]);
  const entry = live(key);
  const next = Number(entry?.value ?? 0) + 1;
  if (entry) entry.value = String(next); else put(key, String(next), ttl);
  return next;
}

/** Field-level writes, so two people saving at once never overwrite each other. */
export async function setFields(key: string, fields: Record<string, unknown>, ttl: number): Promise<void> {
  const pairs = Object.entries(fields).map(([f, v]) => [f, JSON.stringify(v)] as const);
  if (config()) {
    await redis([['HSET', key, ...pairs.flat()], ['EXPIRE', key, ttl]]);
    return;
  }
  const current = live(key)?.value;
  const map = current instanceof Map ? current : new Map<string, string>();
  for (const [f, v] of pairs) map.set(f, v);
  put(key, map, ttl);
}

/** True only for the first caller to claim the field. */
export async function claimField(key: string, field: string, value: unknown): Promise<boolean> {
  if (config()) return Number((await redis([['HSETNX', key, field, JSON.stringify(value)]]))[0]) === 1;
  const map = live(key)?.value;
  if (!(map instanceof Map) || map.has(field)) return false;
  map.set(field, JSON.stringify(value));
  return true;
}

export async function removeFields(key: string, fields: string[]): Promise<void> {
  if (!fields.length) return;
  if (config()) { await redis([['HDEL', key, ...fields]]); return; }
  const map = live(key)?.value;
  if (map instanceof Map) fields.forEach(f => map.delete(f));
}

export async function getFields(key: string): Promise<Record<string, unknown> | null> {
  let entries: [string, string][];
  if (config()) {
    const flat = (await redis([['HGETALL', key]]))[0];
    const list = Array.isArray(flat) ? flat as string[] : [];
    entries = list.flatMap((v, i) => (i % 2 ? [] : [[v, list[i + 1]] as [string, string]]));
  } else {
    const map = live(key)?.value;
    entries = map instanceof Map ? [...map] : [];
  }
  return entries.length ? Object.fromEntries(entries.map(([f, v]) => [f, JSON.parse(v)])) : null;
}
