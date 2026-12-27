import { afterEach, describe, expect, it } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/db.js';
import { InProcessScheduler } from '../src/scheduler.js';

describe('local API', () => {
  let db: DatabaseSync | undefined;
  let app: ReturnType<typeof createApp> | undefined;
  let scheduler: InProcessScheduler<unknown> | undefined;

  afterEach(async () => {
    if (app) await app.close();
    scheduler?.stop();
    db?.close();
    app = undefined;
    scheduler = undefined;
    db = undefined;
  });

  it('reports health', async () => {
    db = openDatabase(':memory:');
    app = createApp(db);
    const response = await app.inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok', database: 'connected' });
  });

  it('returns an empty article list on a new database', async () => {
    db = openDatabase(':memory:');
    app = createApp(db);
    const response = await app.inject({ method: 'GET', url: '/api/v1/articles' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ articles: [] });
  });

  it('returns eligible articles and filters by topic', async () => {
    db = openDatabase(':memory:');
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO articles (title, canonical_url, original_url, published_at_utc,
      timestamp_status, first_seen_at_utc, topic, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'verified', ?, ?, 'eligible', ?, ?)`).run(
      'Cloud release', 'https://news.example/cloud', 'https://news.example/cloud', now, now, 'cloud', now, now,
    );
    app = createApp(db);
    const response = await app.inject({ method: 'GET', url: '/api/v1/articles?topic=cloud' });
    expect(response.statusCode).toBe(200);
    expect(response.json().articles).toHaveLength(1);
    expect(response.json().articles[0].title).toBe('Cloud release');
  });

  it('rejects invalid article limits', async () => {
    db = openDatabase(':memory:');
    app = createApp(db);
    const response = await app.inject({ method: 'GET', url: '/api/v1/articles?limit=101' });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toBe('invalid_query');
  });

  it('returns sources and collection runs', async () => {
    db = openDatabase(':memory:');
    app = createApp(db);
    const sources = await app.inject({ method: 'GET', url: '/api/v1/sources' });
    const runs = await app.inject({ method: 'GET', url: '/api/v1/runs' });
    expect(sources.json()).toEqual({ sources: [] });
    expect(runs.json()).toEqual({ runs: [] });
  });

  it('serves the dashboard and scheduler status', async () => {
    db = openDatabase(':memory:');
    scheduler = new InProcessScheduler(async () => ({ status: 'succeeded' }), 7_200_000);
    scheduler.start(false);
    app = createApp(db, scheduler);
    const page = await app.inject({ method: 'GET', url: '/' });
    const state = await app.inject({ method: 'GET', url: '/api/v1/scheduler' });
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.body).toContain('Interactive news globe');
    expect(page.body).toContain('Current feed');
    expect(state.json().enabled).toBe(true);
    expect(state.json().intervalMs).toBe(7_200_000);
  });

  it('routes manual refresh through the scheduler single-flight job', async () => {
    db = openDatabase(':memory:');
    scheduler = new InProcessScheduler(async () => ({ status: 'succeeded', runId: 8 }), 7_200_000);
    app = createApp(db, scheduler);
    const response = await app.inject({ method: 'POST', url: '/api/v1/runs' });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({ status: 'succeeded', runId: 8 });
  });
});
