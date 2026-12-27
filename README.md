# SaaS & Software News Scheduler

Local-first project foundation for a two-hour SaaS and software news digest.

## Requirements

- Node.js 24.8 or newer (uses Node's built-in `node:sqlite` module)
- npm

## Commands

```powershell
npm install
npm run db:init
npm run collect
npm run summarize
npm test
npm run build
npm run dev
```

The local API binds to `127.0.0.1:4317` by default. It exposes health, article, current-digest, source, run-history, collection, and summary endpoints. `npm run collect` fetches configured RSS/Atom feeds, applies relevance ranking and title-based duplicate clustering, and stores articles from the previous 24 hours. `npm run summarize` retries AI summaries for current non-duplicate articles.

AI summaries use the OpenAI Responses API when `OPENAI_API_KEY` is configured. Set `OPENAI_MODEL` to select a model. Without a key, the source excerpt remains available and the article is marked `summaryStatus: unavailable`; the app does not claim a feed excerpt is an AI summary.

Run `npm start` and open `http://127.0.0.1:4317/` for the in-app dashboard. The service collects immediately on startup and repeats every two hours while the process is running. The dashboard reloads the latest top-five digest every minute and shows the next scheduled collection. If the laptop sleeps or the app stops, collections pause until the service runs again.

To send the same top-five digest by email, fill the ignored `.env` file from `.env.example`, then run `npm run config:check`, `npm run digest` once, and `powershell -ExecutionPolicy Bypass -File scripts/register-scheduler.ps1`. The Task Scheduler script refuses registration until SMTP recipient/sender credentials and an OpenAI key are configured. The task repeats every two hours while the Windows user is signed in. Its local log is `logs/scheduled-digest.log`.

The SQLite database is created at `data/news.sqlite`; database files are ignored by Git. Node's SQLite module may emit an experimental-feature warning depending on the Node release.
