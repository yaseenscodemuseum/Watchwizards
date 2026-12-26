'use client';

import { useRef, useState } from 'react';
import { Loading } from '@/components/Loading.tsx';
import { PreferenceForm } from '@/components/PreferenceForm.tsx';
import { Deck } from '@/components/TitleCard.tsx';
import { tasteForRequest } from '@/lib/taste.ts';
import { titleKey, type Mode, type Preferences, type RecommendRequest, type RecommendResponse } from '@/lib/types.ts';

export function Solo() {
  const [preferences, setPreferences] = useState<Preferences>();
  const [response, setResponse] = useState<RecommendResponse | null>(null);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Everything shown this session, so "different" never circles back
  const shown = useRef(new Set<string>());

  async function ask(p: Preferences, mode: Mode) {
    setPreferences(p);
    setBusy(true);
    setError('');
    const taste = tasteForRequest();
    const request: RecommendRequest = {
      ...taste, preferences: p, mode,
      exclude: [...new Set([...shown.current, ...taste.exclude])].slice(0, 500),
      current: mode === 'fresh' ? [] : (response?.results ?? []).map(({ id, type, title, year }) => ({ id, type, title, year }))
    };
    try {
      const reply = await fetch('/api/recommendations', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request)
      });
      const data = await reply.json();
      if (!reply.ok) throw new Error(data.error);
      const found = data as RecommendResponse;
      found.results.forEach(t => shown.current.add(titleKey(t)));
      setResponse(found);
      setIndex(0);
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Could not reach the wizards. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  if (busy) return <Loading />;
  return (
    <>
      <h1 className="heading">{response ? 'Your five for tonight' : 'Personal recommendations'}</h1>
      {error && <p className="notice error" role="alert">{error}</p>}
      {response && preferences ? (
        <>
          {response.notes.map(n => <p key={n} className="notice">{n}</p>)}
          <Deck titles={response.results} index={index} onSelect={setIndex} />
          <div className="actions">
            <button className="button" onClick={() => ask(preferences, 'similar')}>More like these</button>
            <a className="button" href="https://fmhy.net/video" target="_blank" rel="noopener noreferrer">Cast Here</a>
            <button className="button" onClick={() => ask(preferences, 'different')}>Something different</button>
            <button className="button quiet" onClick={() => { shown.current.clear(); setResponse(null); setError(''); }}>Change my answers</button>
          </div>
        </>
      ) : (
        <PreferenceForm initial={preferences} submitLabel="Find my five" busy={busy} onSubmit={p => ask(p, 'fresh')} />
      )}
    </>
  );
}
