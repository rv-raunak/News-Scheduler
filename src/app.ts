import Fastify, { type FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';
import { collectNews } from './collector.js';
import { summarizePendingArticles } from './summarizer.js';
import { dashboardHtml } from './dashboard.js';
import type { InProcessScheduler } from './scheduler.js';

const articleQuerySchema = z.object({
  topic: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export function createApp(db: DatabaseSync, scheduler?: Pick<InProcessScheduler<unknown>, 'status' | 'runNow'>): FastifyInstance {
  const app = Fastify({ logger: false });

  app.get('/', async (_request, reply) => reply.type('text/html; charset=utf-8').send(dashboardHtml));
  app.get('/globe.js', async (_request, reply) => {
    try {
      const bundle = await readFile(resolve(process.cwd(), 'dist/public/globe.js'), 'utf8');
      return reply.type('text/javascript; charset=utf-8').header('cache-control', 'no-cache').send(bundle);
    } catch {
      return reply.code(503).send({ error: 'globe_bundle_missing', message: 'Run npm run build before starting the app.' });
    }
  });
  app.get('/health', () => ({ status: 'ok', database: 'connected' }));
  app.get('/api/v1/scheduler', () => scheduler?.status() ?? {
    enabled: false, intervalMs: 7_200_000, nextRunAt: null, lastRunAt: null, running: false, lastError: null, lastResult: null,
  });

  app.get('/api/v1/articles', async (request, reply) => {
    const parsed = articleQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_query', details: parsed.error.issues });
    }

    const { topic, limit } = parsed.data;
    const rows = topic
      ? db.prepare(`SELECT id, title, canonical_url AS url, published_at_utc AS publishedAt,
          timestamp_status AS timestampStatus, topic, COALESCE(ai_summary, summary) AS summary,
          summary_status AS summaryStatus, summary_model AS summaryModel,
          relevance_score AS relevanceScore, duplicate_similarity AS duplicateSimilarity
          FROM articles WHERE status = 'eligible' AND duplicate_of IS NULL AND topic = ?
          ORDER BY published_at_utc DESC LIMIT ?`).all(topic, limit)
      : db.prepare(`SELECT id, title, canonical_url AS url, published_at_utc AS publishedAt,
          timestamp_status AS timestampStatus, topic, COALESCE(ai_summary, summary) AS summary,
          summary_status AS summaryStatus, summary_model AS summaryModel,
          relevance_score AS relevanceScore, duplicate_similarity AS duplicateSimilarity
          FROM articles WHERE status = 'eligible' AND duplicate_of IS NULL
          ORDER BY published_at_utc DESC LIMIT ?`).all(limit);
    return { articles: rows };
  });

  app.get('/api/v1/digest/current', () => {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    return {
      windowStart: cutoff,
      generatedAt: new Date().toISOString(),
      articles: db.prepare(`SELECT id, title, canonical_url AS url, published_at_utc AS publishedAt,
        timestamp_status AS timestampStatus, topic, COALESCE(ai_summary, summary) AS summary,
        summary_status AS summaryStatus, summary_model AS summaryModel,
        relevance_score AS relevanceScore
        FROM articles WHERE status = 'eligible' AND duplicate_of IS NULL AND published_at_utc >= ?
        ORDER BY relevance_score DESC, published_at_utc DESC LIMIT 5`).all(cutoff),
    };
  });

  app.get('/api/v1/sources', () => ({
    sources: db.prepare(`SELECT id, name, base_url AS baseUrl, feed_url AS feedUrl,
      source_type AS sourceType, enabled, trust_weight AS trustWeight, last_checked_at AS lastCheckedAt
      FROM sources ORDER BY name`).all(),
  }));

  app.get('/api/v1/runs', async (request, reply) => {
    const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(20) }).safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: 'invalid_query', details: query.error.issues });
    return { runs: db.prepare(`SELECT id, started_at_utc AS startedAt, finished_at_utc AS finishedAt,
      status, sources_checked AS sourcesChecked, items_found AS itemsFound,
      items_eligible AS itemsEligible, error_summary AS errorSummary
      FROM collection_runs ORDER BY id DESC LIMIT ?`).all(query.data.limit) };
  });

  app.post('/api/v1/runs', async (_request, reply) => {
    const result = scheduler ? await scheduler.runNow() : await collectNews(db);
    const failed = typeof result === 'object' && result !== null && 'status' in result && result.status === 'failed';
    return reply.code(failed ? 503 : 201).send(result);
  });

  app.post('/api/v1/summaries', async () => ({ summaries: await summarizePendingArticles(db) }));

  return app;
}
