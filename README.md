# WatchWizards

Describe your mood and get five films or shows worth watching, with where to stream them. Alone, or with friends who vote in secret.

## Features

- **Solo**: say what you want in your own words, or use the options (genre, language, people, years, length, rating, streaming services). Nothing is required.
- **More like these / Something different**: refine without repeats.
- **Taste memory**: love, dislike, seen and watchlist, kept in the browser. No account.
- **Where to watch**: streaming, free and rental options per country, plus trailers and age ratings.
- **Group**: open a room, share the link, everyone adds their tastes, then vote privately on one shortlist. A title somebody vetoed never beats one nobody did.
- **Popular right now**: new releases from the last three months.

## How recommendations work

1. **Gather**, in parallel: 14 ideas from an AI model, TMDB's "people also liked" for titles you named or loved, and a TMDB catalogue search.
2. **Verify** each AI idea against TMDB by title and year, so invented titles and wrong remakes are dropped.
3. **Filter** on hard limits. If a year range is too narrow it widens by two years, and says so.
4. **Rank** with reciprocal rank fusion plus genre fit, vote-weighted rating and style. In groups, the least happy person counts extra.
5. **Pick** five with maximal marginal relevance, so they are real alternatives.

The model only supplies ideas, so any model works, and if every AI is down the catalogue alone still answers.

TMDB's API terms restrict using its content with AI. Prompts therefore hold only the visitor's words and bare titles with years, and a test enforces it. If you plan to grow or earn from this app, ask TMDB for permission first.

## Setup

Needs Node.js 20.9+ (22.18+ for the tests).

```bash
npm install
npm run dev:mock   # try everything offline, no keys needed
npm run dev        # the real thing, needs .env.local
npm test
npm run build && npm start
```

`.env.local`:

```env
# Required, free: https://www.themoviedb.org/settings/api
TMDB_API_KEY=

# AI: any one is enough. Tried in this order, free tiers first.
GEMINI_API_KEY=        # free tier   https://aistudio.google.com/apikey
GROQ_API_KEY=          # free tier   https://console.groq.com/keys
OPENROUTER_API_KEY=    # free models https://openrouter.ai/keys
ANTHROPIC_API_KEY=     # paid
OPENAI_API_KEY=        # paid

# Optional
OMDB_API_KEY=              # IMDb and Rotten Tomatoes scores, free https://www.omdbapi.com/apikey.aspx
UPSTASH_REDIS_REST_URL=    # needed for group rooms on Vercel, free https://upstash.com
UPSTASH_REDIS_REST_TOKEN=
```

Models get retired, so each one can be changed without touching code: `GEMINI_MODEL`, `GEMINI_LITE_MODEL`, `GROQ_MODEL`, `OPENROUTER_MODEL`, `CLAUDE_MODEL`, `OPENAI_MODEL`. `AI_ORDER=groq,gemini` changes the order. `CUSTOM_AI_URL` and `CUSTOM_AI_MODEL` add any OpenAI-compatible server, such as a local Ollama.

Without Upstash, rooms live in memory: fine locally or in one container, but not on Vercel.

## Credits

If you use this repo, please credit me or send me a photo of you using it on one of my socials — it'd make me really happy to see people appreciating my work.

- **Website**: [yaseensportfolio.vercel.app](https://yaseensportfolio.vercel.app)
- **Instagram**: [@yaleftonseen](https://www.instagram.com/yaleftonseen/)
- **Email**: yaseenabdulaziz18@gmail.com
- **LinkedIn**: [Mohammad Yaseen Abdul Aziz](https://www.linkedin.com/in/mohammad-yaseen-abdul-aziz/)
- **GitHub**: [yaseenscodemuseum](https://github.com/yaseenscodemuseum)

## Acknowledgments

- This product uses the [TMDB](https://www.themoviedb.org/) API but is not endorsed or certified by TMDB
- Streaming availability by [JustWatch](https://www.justwatch.com/)
- [Vercel](https://vercel.com/) for hosting

---

Made with a lot of sweat, broken furniture, and effort by Yaseen
