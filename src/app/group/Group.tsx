'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loading } from '@/components/Loading.tsx';
import { PreferenceForm } from '@/components/PreferenceForm.tsx';
import { Deck, TitleCard } from '@/components/TitleCard.tsx';
import type { RoomView } from '@/lib/types.ts';

const SESSION = 'watchwizards:room';
const POLL_MS = 3000;
const VOTES: [number, string][] = [[2, 'Yes!'], [1, 'Maybe'], [0, 'No']];

interface Seat { code: string; token: string }

async function send<T>(url: string, options: { token?: string; body?: unknown } = {}): Promise<T> {
  const reply = await fetch(url, {
    method: options.body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(options.token && { 'x-room-token': options.token }) },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const data = await reply.json().catch(() => ({}));
  if (!reply.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Please try again.'), { status: reply.status });
  return data;
}

export function Group({ invited }: { invited: string }) {
  const [seat, setSeat] = useState<Seat | null>(null);
  const [room, setRoom] = useState<RoomView | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState(invited);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const leave = useCallback((message = '') => {
    sessionStorage.removeItem(SESSION);
    setSeat(null);
    setRoom(null);
    setError(message);
  }, []);

  const fail = useCallback((e: unknown) => {
    const { status, message } = e as { status?: number; message: string };
    if (status === 403 || status === 404 || status === 410) leave(status === 410 ? '' : message);
    else setError(message);
  }, [leave]);

  // A refresh should not cost you your seat
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(SESSION) ?? 'null') as Seat | null;
      if (saved && (!invited || saved.code === invited)) setSeat(saved);
    } catch { /* no saved seat */ }
  }, [invited]);

  // Poll only while the tab is visible and there is still something to wait for
  const done = room?.phase === 'done';
  useEffect(() => {
    if (!seat || done) return;
    let stopped = false;
    const check = () => {
      if (document.hidden) return;
      send<RoomView>(`/api/rooms/${seat.code}`, { token: seat.token })
        .then(r => { if (!stopped) setRoom(r); })
        .catch(e => { if (!stopped && e.status) fail(e); });
    };
    check();
    const timer = setInterval(check, POLL_MS);
    document.addEventListener('visibilitychange', check);
    return () => { stopped = true; clearInterval(timer); document.removeEventListener('visibilitychange', check); };
  }, [seat, done, fail]);

  async function enter(join: boolean) {
    setBusy(true);
    setError('');
    try {
      const next = await send<Seat>('/api/rooms', { body: join ? { name, code } : { name } });
      sessionStorage.setItem(SESSION, JSON.stringify(next));
      setSeat(next);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function act(body: Record<string, unknown>) {
    if (!seat) return;
    setError('');
    try {
      setRoom(await send<RoomView>(`/api/rooms/${seat.code}`, { token: seat.token, body }));
    } catch (e) {
      fail(e);
    }
  }

  async function invite() {
    const url = `${location.origin}/group?room=${seat!.code}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Movie night', text: 'Help us pick something to watch', url });
      else { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    } catch { /* share sheet closed */ }
  }

  const problem = error || room?.error;
  const alert = problem && <p className="notice error" role="alert">{problem}</p>;

  if (!seat) {
    return (
      <>
        <h1 className="heading">Group movie night</h1>
        {alert}
        <form className="panel form narrow" onSubmit={e => { e.preventDefault(); enter(code.length > 0); }}>
          <p>Everyone shares what they like on their own phone. You get one shortlist, then vote in secret.</p>
          <div className="field">
            <label htmlFor="name">Your name</label>
            <input id="name" value={name} maxLength={24} required autoComplete="nickname" onChange={e => setName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="code">Room code <small>(leave empty to start a new room)</small></label>
            <input id="code" className="code-input" value={code} maxLength={6} autoComplete="off" autoCapitalize="characters"
              onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
          </div>
          <button className="button" disabled={busy}>{code ? 'Join the room' : 'Start a room'}</button>
        </form>
      </>
    );
  }
  if (!room) return <>{alert}<Loading>Opening the room</Loading></>;
  if (room.phase === 'choosing') return <Loading>Finding common ground</Loading>;

  const me = room.members.find(m => m.you)!;
  const people = (flag: 'ready' | 'voted', word: string) => (
    <ul className="members">
      {room.members.map((m, i) => (
        <li key={i} data-on={m[flag]}>{m.name}{m.you && ' (you)'}{m.host && !m.you && ' (host)'} <span>{m[flag] ? word : 'thinking'}</span></li>
      ))}
    </ul>
  );

  if (room.phase === 'lobby') {
    const ready = room.members.filter(m => m.ready).length;
    return (
      <>
        <h1 className="heading">Room <span className="code">{room.code}</span></h1>
        {alert}
        <section className="panel lobby">
          {people('ready', 'ready')}
          <div className="actions">
            <button className="button quiet" onClick={invite}>{copied ? 'Link copied' : 'Invite friends'}</button>
            {room.isHost
              ? <button className="button" disabled={!ready || busy} onClick={async () => { setBusy(true); await act({ action: 'start' }); setIndex(0); setBusy(false); }}>
                  {busy ? 'Finding common ground…' : `Choose for us (${ready} of ${room.members.length} ready)`}</button>
              : <button className="button quiet" onClick={() => act({ action: 'leave' })}>Leave</button>}
          </div>
        </section>
        {me.ready && !editing
          ? <p className="notice">Your tastes are in. {room.isHost ? 'Start whenever everyone is ready.' : 'Waiting for the host to start.'}{' '}
              <button className="text-button" onClick={() => setEditing(true)}>Change them</button></p>
          : <PreferenceForm submitLabel="I'm ready" busy={busy}
              onSubmit={async preferences => { await act({ action: 'ready', preferences }); setEditing(false); }} />}
      </>
    );
  }

  if (room.phase === 'done' && room.tally) {
    const top = room.tally.slice(0, 3).map(t => ({ ...t, title: room.deck.find(d => d.key === t.key)! }));
    return (
      <>
        <h1 className="heading">Tonight you are watching</h1>
        {alert}
        <TitleCard title={top[0].title} />
        <ol className="podium panel">
          {top.map(t => <li key={t.key}><b>{t.title.title}</b> <span>{t.yes} yes, {t.maybe} maybe, {t.no} no</span></li>)}
        </ol>
        <div className="actions"><button className="button quiet" onClick={() => leave()}>New room</button></div>
      </>
    );
  }

  const voted = room.deck.filter(t => room.myVotes[t.key] !== undefined).length;
  return (
    <>
      <h1 className="heading">Vote on the shortlist</h1>
      {alert}
      {room.notes.map(n => <p key={n} className="notice">{n}</p>)}
      <Deck titles={room.deck} index={index} onSelect={setIndex} mark={t => VOTES.find(([v]) => v === room.myVotes[t.key])?.[1]}>
        {title => (
          <div className="vote" role="group" aria-label={`Your vote for ${title.title}`}>
            {VOTES.map(([value, label]) => (
              <button key={value} className="chip" aria-pressed={room.myVotes[title.key] === value} onClick={async () => {
                const next = room.deck.findIndex((t, i) => i !== index && room.myVotes[t.key] === undefined);
                await act({ action: 'vote', key: title.key, value });
                if (next >= 0) setIndex(next);
              }}>{label}</button>
            ))}
          </div>
        )}
      </Deck>
      <section className="panel lobby">
        <p>{voted === room.deck.length ? 'All your votes are in.' : `You have voted on ${voted} of ${room.deck.length}.`} Nobody sees how you voted.</p>
        {people('voted', 'voted')}
        {room.isHost && <div className="actions"><button className="button quiet" onClick={() => act({ action: 'close' })}>End voting now</button></div>}
      </section>
    </>
  );
}
