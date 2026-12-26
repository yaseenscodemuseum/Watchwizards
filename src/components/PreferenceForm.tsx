'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { DEFAULT_PREFERENCES, GENRES, LANGUAGES, REGIONS, VIBES } from '@/lib/catalog.ts';
import { loadHome, saveHome } from '@/lib/taste.ts';
import type { MediaType, Preferences, Vibe } from '@/lib/types.ts';

interface Service { id: number; name: string; logo: string | null }

const IDEAS = [
  'A slow-burn mystery for a rainy night',
  'Something funny that is secretly about grief',
  'Time travel that actually makes sense',
  'A heist with a crew I will miss afterwards'
];
const RUNTIMES = [['', 'Any length'], ['95', 'Under 95 min'], ['120', 'Under 2 hours'], ['150', 'Under 2½ hours']];

function Chips<T extends string | number>({ legend, options, value, onChange }: {
  legend: string; options: [T, string][]; value: T[]; onChange: (v: T[]) => void;
}) {
  return (
    <fieldset className="field">
      <legend>{legend}</legend>
      <div className="chips">
        {options.map(([id, label]) => (
          <button key={id} type="button" className="chip" aria-pressed={value.includes(id)}
            onClick={() => onChange(value.includes(id) ? value.filter(v => v !== id) : [...value, id])}>
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

const list = (s: string) => s.split(',').map(x => x.trim()).filter(Boolean);
const number = (s: string) => (s.trim() && Number.isFinite(Number(s)) ? Number(s) : null);

export function PreferenceForm({ initial, submitLabel, busy, onSubmit }: {
  initial?: Preferences; submitLabel: string; busy: boolean; onSubmit: (p: Preferences) => void;
}) {
  const [p, setP] = useState<Preferences>(initial ?? DEFAULT_PREFERENCES);
  // Comma lists stay as typed text until submit, so typing a comma works
  const [similar, setSimilar] = useState(p.similarTo.join(', '));
  const [people, setPeople] = useState(p.people.join(', '));
  const [years, setYears] = useState([String(p.yearFrom ?? ''), String(p.yearTo ?? '')]);
  const [services, setServices] = useState<Service[]>([]);
  const [open, setOpen] = useState(false);
  const story = useRef<HTMLTextAreaElement>(null);
  const set = (patch: Partial<Preferences>) => setP(old => ({ ...old, ...patch }));

  useEffect(() => {
    if (initial) return;
    const home = loadHome();
    const guess = navigator.language.split('-')[1]?.toUpperCase();
    const region = home?.region && REGIONS[home.region] ? home.region : guess && REGIONS[guess] ? guess : 'US';
    set({ region, services: Array.isArray(home?.services) ? home.services : [] });
  }, [initial]);

  // The service list is only needed once the extra options are open
  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    fetch(`/api/services?region=${p.region}`, { signal: abort.signal })
      .then(r => (r.ok ? r.json() : { services: [] }))
      .then(d => setServices(d.services))
      .catch(() => undefined);
    return () => abort.abort();
  }, [open, p.region]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    saveHome(p.region, p.services);
    onSubmit({
      ...p, similarTo: list(similar), people: list(people),
      yearFrom: number(years[0]), yearTo: number(years[1])
    });
  };

  return (
    <form className="panel form" onSubmit={submit}>
      <div className="field">
        <label htmlFor="story">What are you in the mood for?</label>
        <textarea id="story" ref={story} rows={3} maxLength={600} value={p.story}
          placeholder="Describe a feeling, a plot, a night. Anything helps, and nothing is required."
          onChange={e => set({ story: e.target.value })} />
        <div className="ideas">
          {IDEAS.map(idea => (
            <button key={idea} type="button" onClick={() => { set({ story: idea }); story.current?.focus(); }}>{idea}</button>
          ))}
        </div>
      </div>

      <Chips<MediaType> legend="Watching" options={[['movie', 'Movies'], ['tv', 'Shows']]} value={p.types}
        onChange={types => set({ types: types.length ? types : p.types })} />
      <Chips legend="Genres" options={Object.keys(GENRES).map(g => [g, g])} value={p.genres} onChange={genres => set({ genres })} />

      <fieldset className="field">
        <legend>Style</legend>
        <div className="chips">
          {(Object.entries(VIBES) as [Vibe, string][]).map(([id, label]) => (
            <label key={id} className="chip">
              <input type="radio" name="vibe" checked={p.vibe === id} onChange={() => set({ vibe: id })} />{label}
            </label>
          ))}
        </div>
      </fieldset>

      <details className="more" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
        <summary>More options</summary>
        <Chips legend="Original language" options={Object.entries(LANGUAGES)} value={p.languages} onChange={languages => set({ languages })} />
        <div className="columns">
          <div className="field">
            <label htmlFor="similar">Titles you loved</label>
            <input id="similar" value={similar} onChange={e => setSimilar(e.target.value)} placeholder="Heat, Dark, Amélie" />
          </div>
          <div className="field">
            <label htmlFor="people">Actors or directors</label>
            <input id="people" value={people} onChange={e => setPeople(e.target.value)} placeholder="Tilda Swinton, Bong Joon-ho" />
          </div>
          <div className="field">
            <label htmlFor="from">Released between</label>
            <div className="pair">
              <input id="from" inputMode="numeric" maxLength={4} pattern="\d{4}" title="A four-digit year" value={years[0]}
                placeholder="From" onChange={e => setYears([e.target.value, years[1]])} />
              <input aria-label="Released before" inputMode="numeric" maxLength={4} pattern="\d{4}" title="A four-digit year"
                value={years[1]} placeholder="To" onChange={e => setYears([years[0], e.target.value])} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="runtime">Length</label>
            <select id="runtime" value={p.maxRuntime ?? ''} onChange={e => set({ maxRuntime: number(e.target.value) })}>
              {RUNTIMES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="rating">Lowest rating</label>
            <select id="rating" value={p.minRating ?? ''} onChange={e => set({ minRating: number(e.target.value) })}>
              <option value="">Any rating</option>
              {[6, 6.5, 7, 7.5, 8].map(r => <option key={r} value={r}>{r.toFixed(1)} and up</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="region">Where you watch</label>
            <select id="region" value={p.region} onChange={e => set({ region: e.target.value, services: [] })}>
              {Object.entries(REGIONS).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          </div>
        </div>
        {services.length > 0 && (
          <Chips legend="Your services (shown first)" options={services.map(s => [s.id, s.name])} value={p.services}
            onChange={ids => set({ services: ids })} />
        )}
        <label className="check">
          <input type="checkbox" checked={p.mature} onChange={e => set({ mature: e.target.checked })} />
          Include adults-only titles (18+)
        </label>
      </details>

      <button className="button" disabled={busy}>{submitLabel}</button>
    </form>
  );
}
