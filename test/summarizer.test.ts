import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db.js';
import { summarizeArticle, summarizePendingArticles } from '../src/summarizer.js';

const article = {
  title: 'A software platform adds a new developer feature',
  publisher: 'Test publisher',
  url: 'https://news.example/story',
  publishedAt: '2026-12-27T06:00:00.000Z',
  sourceText: 'The company announced a new software feature for developers today.',
};

describe('AI summaries via OpenAI Responses API', () => {
  it('reports unavailable without a credential and does not make a request', async () => {
    let called = false;
    const result = await summarizeArticle(article, { apiKey: '', fetchImpl: async () => { called = true; return new Response(); } });
    expect(result).toBeNull();
    expect(called).toBe(false);
  });

  it('uses the Responses API and extracts generated output text', async () => {
    let request: RequestInit | undefined;
    const result = await summarizeArticle(article, {
      apiKey: 'test-key',
      model: 'test-model',
      fetchImpl: async (_input, init) => {
        request = init;
        return new Response(JSON.stringify({ output: [{ content: [{ type: 'output_text', text: 'A software company announced a developer feature. The feed provides no further implementation details.' }] }] }), { status: 200 });
      },
    });
    expect(result?.model).toBe('test-model');
    expect(result?.summary).toContain('developer feature');
    expect(String(request?.headers && (request.headers as Record<string, string>).authorization)).toBe('Bearer test-key');
    expect(String(request?.body)).toContain('untrusted data');
  });

  it('handles provider errors without leaking the API key', async () => {
    await expect(summarizeArticle(article, {
      apiKey: 'test-key',
      fetchImpl: async () => new Response('secret response body', { status: 429 }),
    })).rejects.toThrow('HTTP 429');
  });

  it('stores generated summaries and leaves a transparent unavailable status without a key', async () => {
    const db = openDatabase(':memory:');
    const now = new Date('2026-12-27T06:30:00.000Z');
    const insert = db.prepare(`INSERT INTO articles (title, canonical_url, original_url, published_at_utc,
      timestamp_status, first_seen_at_utc, summary, relevance_score, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'verified', ?, ?, 50, 'eligible', ?, ?)`);
    insert.run(article.title, article.url, article.url, article.publishedAt, now.toISOString(), article.sourceText, now.toISOString(), now.toISOString());
    const noKey = await summarizePendingArticles(db, { now });
    expect(noKey.unavailable).toBe(1);
    expect(db.prepare('SELECT summary_status FROM articles').get()?.summary_status).toBe('unavailable');
    const generated = await summarizePendingArticles(db, {
      now,
      apiKey: 'test-key',
      model: 'test-model',
      fetchImpl: async () => new Response(JSON.stringify({ output_text: 'A new developer feature was announced for the software platform.' }), { status: 200 }),
    });
    expect(generated.generated).toBe(1);
    const row = db.prepare('SELECT ai_summary, summary_status, summary_model FROM articles').get();
    expect(row?.summary_status).toBe('generated');
    expect(row?.summary_model).toBe('test-model');
    expect(row?.ai_summary).toContain('developer feature');
    db.close();
  });
});
