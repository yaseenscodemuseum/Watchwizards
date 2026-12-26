export type MediaType = 'movie' | 'tv';
export type Vibe = 'crowd' | 'acclaimed' | 'gems';
export type Mode = 'fresh' | 'similar' | 'different';

/** A title the user has reacted to. Only names and years ever reach an AI model. */
export interface TitleRef {
  id: number;
  type: MediaType;
  title: string;
  year: number | null;
}

export interface Preferences {
  types: MediaType[];
  languages: string[];
  genres: string[];
  story: string;
  similarTo: string[];
  people: string[];
  yearFrom: number | null;
  yearTo: number | null;
  minRating: number | null;
  maxRuntime: number | null;
  mature: boolean;
  vibe: Vibe;
  region: string;
  services: number[];
}

export interface RecommendRequest {
  preferences: Preferences;
  mode: Mode;
  /** What is on screen now: the anchor for "more like these" / "something different". */
  current: TitleRef[];
  liked: TitleRef[];
  disliked: TitleRef[];
  /** Keys ("movie:123") that must never come back: seen, disliked, already shown. */
  exclude: string[];
}

export interface WatchOption {
  id: number;
  name: string;
  logo: string | null;
  kind: 'stream' | 'free' | 'rent';
}

export interface Title extends TitleRef {
  key: string;
  overview: string;
  reason: string;
  poster: string | null;
  releaseDate: string | null;
  genres: string[];
  language: string;
  rating: number;
  votes: number;
  imdbRating: number | null;
  rottenTomatoes: string | null;
  runtime: number | null;
  seasons: number | null;
  certification: string | null;
  director: string;
  cast: string[];
  trailerUrl: string | null;
  watch: WatchOption[];
  watchUrl: string | null;
  onYourServices: boolean;
  tmdbUrl: string;
  imdbUrl: string | null;
}

export interface RecommendResponse {
  results: Title[];
  /** Plain-language notes, e.g. that the year range was widened. */
  notes: string[];
  engine: string;
}

export interface RoomMember {
  name: string;
  ready: boolean;
  voted: boolean;
  host: boolean;
  you: boolean;
}

export interface RoomTally {
  key: string;
  score: number;
  yes: number;
  maybe: number;
  no: number;
}

export interface RoomView {
  code: string;
  phase: 'lobby' | 'choosing' | 'voting' | 'done';
  members: RoomMember[];
  isHost: boolean;
  deck: Title[];
  notes: string[];
  myVotes: Record<string, number>;
  /** Present only once everyone has voted or the host closes the vote. */
  tally: RoomTally[] | null;
  error: string | null;
}

export const titleKey = (t: { type: MediaType; id: number }) => `${t.type}:${t.id}`;
