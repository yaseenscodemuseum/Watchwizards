import type { MediaType } from '../types.ts';

export interface Idea {
  title: string;
  englishTitle: string;
  year: number | null;
  type: MediaType;
  language: string;
  reason: string;
}

export interface Prompt { system: string; user: string }

/** Constrains output on providers that support it; still validated after. */
const SCHEMA = {
  type: 'object',
  properties: {
    picks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Original title in its native script' },
          englishTitle: { type: 'string', description: 'English title, or "" if the same' },
          year: { type: 'integer', description: 'First release or first air year' },
          type: { type: 'string', enum: ['movie', 'tv'] },
          language: { type: 'string', description: 'ISO 639-1 code of the original language' },
          reason: { type: 'string', description: 'Why it suits this request, 25 words at most, no spoilers' }
        },
        required: ['title', 'englishTitle', 'year', 'type', 'language', 'reason'],
        additionalProperties: false
      }
    }
  },
  required: ['picks'],
  additionalProperties: false
};

/** Accepts fenced or slightly wrapped JSON, and drops malformed entries. */
export function parseIdeas(raw: string): Idea[] {
  const start = raw.indexOf('{'), end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON in the reply');
  const picks = (JSON.parse(raw.slice(start, end + 1)) as { picks?: unknown }).picks;
  if (!Array.isArray(picks)) throw new Error('reply has no picks');
  const seen = new Set<string>();
  const ideas = picks.flatMap((p): Idea[] => {
    const title = String(p?.title ?? '').trim().slice(0, 200);
    const year = Number(String(p?.year ?? '').match(/\d{4}/)?.[0]) || null;
    const id = `${title.toLowerCase()}|${year}`;
    if (!title || seen.has(id)) return [];
    seen.add(id);
    return [{
      title, year,
      englishTitle: String(p.englishTitle ?? '').trim().slice(0, 200),
      type: p.type === 'tv' ? 'tv' : 'movie',
      language: String(p.language ?? '').trim().toLowerCase().slice(0, 2),
      reason: String(p.reason ?? '').trim().slice(0, 300)
    }];
  });
  if (!ideas.length) throw new Error('reply has no usable picks');
  return ideas.slice(0, 20);
}

interface Provider {
  id: string;
  key: () => string | undefined;
  model: () => string;
  call: (prompt: Prompt, model: string, key: string, signal: AbortSignal) => Promise<string>;
}

class HttpError extends Error {
  status: number;
  retryAfter: number;
  constructor(status: number, retryAfter: number) {
    super(`HTTP ${status}`);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

/** Gemini, Groq, OpenRouter, OpenAI, Ollama... all speak this one dialect. */
function chat(url: () => string, extra: Record<string, unknown> = {}): Provider['call'] {
  return async (prompt, model, key, signal) => {
    const response = await fetch(`${url()}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: prompt.system }, { role: 'user', content: prompt.user }],
        response_format: { type: 'json_schema', json_schema: { name: 'picks', strict: true, schema: SCHEMA } },
        ...extra
      }),
      cache: 'no-store',
      signal
    });
    if (!response.ok) throw new HttpError(response.status, Number(response.headers.get('retry-after')) || 0);
    const data = await response.json();
    return data.choices?.[0]?.message?.content ?? '';
  };
}

const claude: Provider['call'] = async (prompt, model, key, signal) => {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: key, maxRetries: 0 });
  const message = await client.messages.create({
    model,
    max_tokens: 6000,
    system: prompt.system,
    messages: [{ role: 'user', content: prompt.user }],
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } }
  }, { signal });
  return message.content.map(block => (block.type === 'text' ? block.text : '')).join('');
};

const env = (name: string, fallback: string) => () => process.env[name] || fallback;
const gemini = chat(env('GEMINI_BASE_URL', 'https://generativelanguage.googleapis.com/v1beta/openai'), { reasoning_effort: 'low' });

/**
 * Free tiers first, then the cheapest paid models. Any one key is enough, and
 * every model id can be changed with an env var when a provider retires one.
 */
const PROVIDERS: Provider[] = [
  { id: 'gemini', key: () => process.env.GEMINI_API_KEY, model: env('GEMINI_MODEL', 'gemini-3.8-flash'), call: gemini },
  { id: 'gemini-lite', key: () => process.env.GEMINI_API_KEY, model: env('GEMINI_LITE_MODEL', 'gemini-3.5-flash-lite'), call: gemini },
  {
    id: 'groq', key: () => process.env.GROQ_API_KEY, model: env('GROQ_MODEL', 'openai/gpt-oss-120b'),
    call: chat(env('GROQ_BASE_URL', 'https://api.groq.com/openai/v1'), { reasoning_effort: 'low', max_completion_tokens: 4000 })
  },
  {
    id: 'openrouter', key: () => process.env.OPENROUTER_API_KEY, model: env('OPENROUTER_MODEL', 'openrouter/free'),
    call: chat(env('OPENROUTER_BASE_URL', 'https://openrouter.ai/api/v1'), { provider: { require_parameters: true } })
  },
  { id: 'claude', key: () => process.env.ANTHROPIC_API_KEY, model: env('CLAUDE_MODEL', 'claude-haiku-5-5'), call: claude },
  {
    id: 'openai', key: () => process.env.OPENAI_API_KEY, model: env('OPENAI_MODEL', 'gpt-6-luna'),
    call: chat(env('OPENAI_BASE_URL', 'https://api.openai.com/v1'))
  },
  {
    // Any other OpenAI-compatible server, e.g. a local Ollama
    id: 'custom', key: () => (process.env.CUSTOM_AI_URL ? process.env.CUSTOM_AI_KEY || 'none' : undefined),
    model: env('CUSTOM_AI_MODEL', ''), call: chat(env('CUSTOM_AI_URL', ''))
  }
];

function activeProviders(): Provider[] {
  const order = process.env.AI_ORDER?.split(',').map(s => s.trim()).filter(Boolean);
  const listed = order ? order.flatMap(id => PROVIDERS.filter(p => p.id === id)) : PROVIDERS;
  return listed.filter(p => p.key());
}

/** Providers that just failed are skipped for a while instead of re-tried on every visit. */
const resting = new Map<string, number>();

function restFor(error: unknown): number {
  const { status = 0, retryAfter = 0 } = error instanceof HttpError
    ? error : { status: Number((error as { status?: number })?.status) || 0 };
  if (status === 429) return Math.max(60, retryAfter);
  if (status >= 400 && status < 500) return 1800; // bad key or retired model
  return status ? 30 : 0;
}

/** Tries providers in order within one overall time budget. Null means none answered. */
export async function askForIdeas(prompt: Prompt, budgetMs = 28000): Promise<{ ideas: Idea[]; engine: string } | null> {
  const deadline = Date.now() + budgetMs;
  for (const provider of activeProviders()) {
    const left = deadline - Date.now();
    if (left < 2000) break;
    if ((resting.get(provider.id) ?? 0) > Date.now()) continue;
    const started = Date.now();
    try {
      const reply = await provider.call(prompt, provider.model(), provider.key()!, AbortSignal.timeout(Math.min(left, 16000)));
      const ideas = parseIdeas(reply);
      console.log(`[ai] ${provider.id}: ${ideas.length} ideas in ${Date.now() - started}ms`);
      return { ideas, engine: provider.id };
    } catch (error) {
      const rest = restFor(error);
      if (rest) resting.set(provider.id, Date.now() + rest * 1000);
      console.warn(`[ai] ${provider.id} failed: ${error instanceof Error ? error.message.slice(0, 200) : error}`);
    }
  }
  return null;
}
