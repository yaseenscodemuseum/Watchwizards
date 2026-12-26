import { spawn } from 'node:child_process';
import { createServer, type IncomingMessage } from 'node:http';

/** Offline stand-in for TMDB and an OpenAI-style AI, for tests and `npm run dev:mock`. */

const G: Record<string, number> = { Action: 28, Adventure: 12, Comedy: 35, Crime: 80, Drama: 18, Mystery: 9648, Romance: 10749, SciFi: 878, Thriller: 53, Horror: 27, Fantasy: 14, TvSciFi: 10765 };
type Row = [id: number, title: string, original: string, date: string, lang: string, genres: string[], rating: number, votes: number, poster?: string, director?: string, runtime?: number, cert?: string];
const MOVIES: Row[] = [
  [496243, 'Parasite', '기생충', '2019-05-30', 'ko', ['Comedy', 'Thriller', 'Drama'], 8.5, 18000, '/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg', 'Bong Joon-ho', 133, 'R'],
  [9001, 'Parasite', 'Parasite', '1982-03-12', 'en', ['Horror'], 4.2, 90],
  [27205, 'Inception', 'Inception', '2010-07-15', 'en', ['Action', 'SciFi', 'Adventure'], 8.4, 36000, '/oYuLEt3zVCKq57qu2F8dT7NIa6f.jpg', 'Christopher Nolan', 148, 'PG-13'],
  [157336, 'Interstellar', 'Interstellar', '2014-11-05', 'en', ['Adventure', 'Drama', 'SciFi'], 8.4, 35000, '/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg', 'Christopher Nolan', 169, 'PG-13'],
  [155, 'The Dark Knight', 'The Dark Knight', '2008-07-16', 'en', ['Drama', 'Action', 'Crime', 'Thriller'], 8.5, 33000, '/qJ2tW6WMUDux911r6m7haRef0WH.jpg', 'Christopher Nolan', 152, 'PG-13'],
  [550, 'Fight Club', 'Fight Club', '1999-10-15', 'en', ['Drama', 'Thriller'], 8.4, 29000, '/pB8BM7pdSp6B6Ih7QZ4DrQ3PmJK.jpg', 'David Fincher', 139, 'R'],
  [1, 'Memories of Murder', '살인의 추억', '2003-05-02', 'ko', ['Crime', 'Drama', 'Thriller'], 8.1, 4000, undefined, 'Bong Joon-ho', 131, 'R'],
  [2, 'The Handmaiden', '아가씨', '2016-06-01', 'ko', ['Thriller', 'Drama', 'Romance'], 8.2, 3700, undefined, 'Park Chan-wook', 145, 'NC-17'],
  [3, 'Coherence', 'Coherence', '2014-08-06', 'en', ['SciFi', 'Thriller', 'Mystery'], 7.2, 2300, undefined, 'James Ward Byrkit', 89, 'NR'],
  [4, 'Knives Out', 'Knives Out', '2019-11-27', 'en', ['Comedy', 'Crime', 'Mystery'], 7.8, 12000, undefined, 'Rian Johnson', 131, 'PG-13'],
  [5, 'Primer', 'Primer', '2004-10-08', 'en', ['SciFi', 'Drama', 'Thriller'], 6.8, 1900, undefined, 'Shane Carruth', 77, 'PG-13'],
  [6, 'The Handbook of Nothing', 'The Handbook of Nothing', '2015-01-01', 'en', ['Comedy'], 9.9, 3, undefined, 'Nobody', 95],
  [7, 'Before Sunrise', 'Before Sunrise', '1995-01-27', 'en', ['Drama', 'Romance'], 8.0, 4000, undefined, 'Richard Linklater', 101, 'R'],
  [8, 'Spirited Away', '千と千尋の神隠し', '2001-07-20', 'ja', ['Fantasy', 'Adventure'], 8.5, 17000, undefined, 'Hayao Miyazaki', 125, 'PG'],
  [9, 'Prisoners', 'Prisoners', '2013-09-19', 'en', ['Drama', 'Thriller', 'Crime'], 8.1, 12000, undefined, 'Denis Villeneuve', 153, 'R']
];
const SHOWS: Row[] = [
  [1396, 'Breaking Bad', 'Breaking Bad', '2008-01-20', 'en', ['Drama', 'Crime'], 8.9, 15000, '/ggFHVNu6YYI5L9pCfOacjizRGt.jpg', 'Vince Gilligan', 47, 'TV-MA'],
  [70523, 'Dark', 'Dark', '2017-12-01', 'de', ['Crime', 'Drama', 'TvSciFi', 'Mystery'], 8.4, 7000, undefined, 'Baran bo Odar', 53, 'TV-MA']
];

const IDEAS = [
  ['기생충', 'Parasite', 2019, 'movie', 'ko'], ['Coherence', '', 2014, 'movie', 'en'],
  ['Inception', '', 2010, 'movie', 'en'], ['A Film That Does Not Exist', '', 2018, 'movie', 'en'],
  ['아가씨', 'The Handmaiden', 2016, 'movie', 'ko'], ['Knives Out', '', 2019, 'movie', 'en'],
  ['Before Sunrise', '', 1995, 'movie', 'en'], ['Dark', '', 2017, 'tv', 'de'], ['Interstellar', '', 2014, 'movie', 'en']
].map(([title, englishTitle, year, type, language]) => ({
  title, englishTitle, year, type, language, reason: `You asked for a mood like this, and ${englishTitle || title} delivers it without wasting a scene.`
}));

const raw = (r: Row, tv: boolean) => ({
  id: r[0], ...(tv ? { name: r[1], original_name: r[2], first_air_date: r[3] } : { title: r[1], original_title: r[2], release_date: r[3] }),
  original_language: r[4], genre_ids: r[5].map(g => G[g]), vote_average: r[6], vote_count: r[7], poster_path: r[8] ?? null,
  popularity: r[7] / 100, overview: `TMDB-SYNOPSIS: a story about ${r[1]} and the people who cross its path one long night.`
});

async function body(request: IncomingMessage) {
  let data = '';
  for await (const chunk of request) data += chunk;
  return data;
}

export interface Mock { url: string; ai: string[]; calls: string[]; aiStatus: number; tmdbDown: boolean; close: () => Promise<void> }

export async function startMock(port = 0, aiDelay = 0): Promise<Mock> {
  const mock = { ai: [] as string[], calls: [] as string[], aiStatus: 200, tmdbDown: false } as Mock;
  const server = createServer(async (request, response) => {
    const url = new URL(request.url!, 'http://mock');
    const send = (data: unknown, status = 200) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(data));
    };
    if (url.pathname.endsWith('/chat/completions')) {
      mock.ai.push(await body(request));
      if (mock.aiStatus !== 200) return send({ error: 'nope' }, mock.aiStatus);
      await new Promise(resolve => setTimeout(resolve, aiDelay));
      return send({ choices: [{ message: { content: '```json\n' + JSON.stringify({ picks: IDEAS }) + '\n```' } }] });
    }
    mock.calls.push(url.pathname + url.search);
    if (mock.tmdbDown) return send({}, 404);
    const q = url.searchParams, path = url.pathname;
    const tv = /\/tv(\/|$)/.test(path), rows = tv ? SHOWS : MOVIES;
    if (path === '/search/keyword') return send({ results: [{ id: 77, name: q.get('query') }] });
    if (path === '/search/person') return send({ results: [{ id: 88 }] });
    if (path.startsWith('/search/')) {
      const query = q.get('query')!.toLowerCase();
      return send({ results: rows.filter(r => r[1].toLowerCase().includes(query) || r[2].includes(q.get('query')!)).map(r => raw(r, tv)) });
    }
    if (path.startsWith('/discover/')) {
      const languages = q.get('with_original_language')?.split('|');
      const genres = q.get('with_genres')?.split('|').map(Number);
      const from = q.get(tv ? 'first_air_date.gte' : 'primary_release_date.gte') ?? '';
      const to = q.get(tv ? 'first_air_date.lte' : 'primary_release_date.lte') ?? '9999';
      return send({ results: rows.filter(r => (!languages || languages.includes(r[4])) && r[3] >= from && r[3] <= to
        && (!genres || r[5].some(g => genres.includes(G[g])))).map(r => raw(r, tv)) });
    }
    if (path.startsWith('/watch/providers')) {
      return send({ results: [[8, 'Netflix'], [119, 'Amazon Prime Video'], [337, 'Disney Plus'], [350, 'Apple TV+'], [11, 'MUBI']]
        .map(([provider_id, provider_name], i) => ({ provider_id, provider_name, logo_path: null, display_priority: i })) });
    }
    const [, , id, sub] = path.split('/');
    const row = rows.find(r => r[0] === Number(id));
    if (!row) return send({}, 404);
    if (sub === 'recommendations') return send({ results: rows.filter(r => r !== row && r[5].some(g => row[5].includes(g))).map(r => raw(r, tv)) });
    return send({
      ...raw(row, tv), genre_ids: undefined, runtime: row[10] ?? null, episode_run_time: [row[10] ?? 45], number_of_seasons: tv ? 3 : undefined,
      created_by: [{ name: row[9] }],
      credits: { crew: [{ job: 'Director', name: row[9] ?? '' }], cast: [{ name: 'Lead Actor' }, { name: 'Second Actor' }] },
      external_ids: { imdb_id: `tt${row[0]}` },
      videos: { results: [{ site: 'YouTube', type: 'Trailer', official: true, key: `trailer-${row[0]}` }] },
      release_dates: { results: [{ iso_3166_1: 'US', release_dates: [{ certification: row[11] ?? '' }] }] },
      content_ratings: { results: [{ iso_3166_1: 'US', rating: row[11] ?? '' }] },
      'watch/providers': { results: { US: { link: 'https://www.themoviedb.org/', ...(row[0] % 2
        ? { flatrate: [{ provider_id: 8, provider_name: 'Netflix' }] }
        : { flatrate: [{ provider_id: 11, provider_name: 'MUBI' }], rent: [{ provider_id: 350, provider_name: 'Apple TV+' }] }) } } }
    });
  });
  await new Promise<void>(resolve => server.listen(port, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  mock.url = `http://127.0.0.1:${address.port}`;
  mock.close = () => new Promise(resolve => { server.closeAllConnections(); server.close(() => resolve()); });
  return mock;
}

// `npm run dev:mock` runs the whole app offline against this server, with no keys
if (process.argv[1]?.endsWith('mock-server.ts')) {
  const { url } = await startMock(0, 1500);
  const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev'], {
    stdio: 'inherit',
    env: { ...process.env, TMDB_API_KEY: 'mock', TMDB_BASE_URL: url, CUSTOM_AI_URL: url, CUSTOM_AI_MODEL: 'mock', AI_ORDER: 'custom', OMDB_API_KEY: '' }
  });
  app.on('exit', code => process.exit(code ?? 0));
}
