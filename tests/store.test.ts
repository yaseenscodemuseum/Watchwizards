import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { claimField, getFields, getValue, increment, isShared, removeFields, setFields, setValue } from '../src/lib/server/store.ts';

// Speaks just enough of the Upstash REST protocol to check the commands we send
const db = new Map<string, any>();
const run = ([name, key, ...a]: any[]): unknown => {
  switch (name) {
    case 'GET': return db.get(key) ?? null;
    case 'SET': if (a.includes('NX') && db.has(key)) return null; db.set(key, String(a[0])); return 'OK';
    case 'INCR': db.set(key, String(Number(db.get(key) ?? 0) + 1)); return Number(db.get(key));
    case 'EXPIRE': return 1;
    case 'HSET': { const h = db.get(key) ?? {}; for (let i = 0; i < a.length; i += 2) h[a[i]] = a[i + 1]; db.set(key, h); return 1; }
    case 'HSETNX': { const h = db.get(key) ?? {}; if (a[0] in h) return 0; h[a[0]] = a[1]; db.set(key, h); return 1; }
    case 'HDEL': a.forEach(f => delete db.get(key)?.[f]); return 1;
    case 'HGETALL': return Object.entries(db.get(key) ?? {}).flat();
  }
  throw new Error(`Unexpected command ${name}`);
};
const server = createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  assert.equal(req.url, '/pipeline');
  assert.equal(req.headers.authorization, 'Bearer secret');
  res.end(JSON.stringify(JSON.parse(body).map((c: any[]) => ({ result: run(c) }))));
});
before(async () => { await new Promise<void>(r => server.listen(0, '127.0.0.1', r)); });
after(() => { server.closeAllConnections(); server.close(); });

async function contract() {
  assert.equal(await getValue('missing'), null);
  await setValue('v', { a: 1 }, 60);
  assert.deepEqual(await getValue('v'), { a: 1 });
  assert.deepEqual([await increment('n', 60), await increment('n', 60)], [1, 2]);
  assert.equal(await getFields('room'), null);
  await setFields('room', { x: 1, y: 'two' }, 60);
  await setFields('room', { z: null }, 60);
  assert.deepEqual([await claimField('room', 'lock', 5), await claimField('room', 'lock', 6)], [true, false]);
  await removeFields('room', ['x']);
  assert.deepEqual(await getFields('room'), { y: 'two', z: null, lock: 5 });
}

test('the in-memory store and Redis behave the same', async () => {
  for (const n of ['UPSTASH_REDIS_REST_URL', 'KV_REST_API_URL']) delete process.env[n];
  assert.equal(isShared(), false);
  await contract();
  process.env.UPSTASH_REDIS_REST_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  process.env.UPSTASH_REDIS_REST_TOKEN = 'secret';
  assert.equal(isShared(), true);
  await contract();
});
