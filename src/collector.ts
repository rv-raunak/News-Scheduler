import Parser from 'rss-parser';
import type { DatabaseSync } from 'node:sqlite';
import { rankArticle, refreshArticleIntelligence } from './intelligence.js';
import { summarizePendingArticles, type SummarizerOptions } from './summarizer.js';

const parser = new Parser({
  timeout: 12_000,
  headers: { 'user-agent': 'SaaSSoftwareNewsScheduler/0.1 (+RSS feed reader)' },
});

type SourceRow = {
  id: number;
  name: string;
  feed_url: string;
  source_type: string;
  trust_weight: number;
};

export type CollectionResult = {
  runId: number;
  status: 'succeeded' | 'partial' | 'failed';
  sourcesChecked: number;
  itemsFound: number;
  itemsEligible: number;
  inserted: number;
  updated: number;
  rejected: number;
  sourceErrors: Array<{ source: string; error: string }>;
  ranked: number;
  duplicateCount: number;
  summariesGenerated: number;
  summariesUnavailable: number;
  summaryErrors: string[];
};

export type CollectorOptions = {
  now?: Date;
  freshnessHours?: number;
  fetchImpl?: typeof fetch;
  summarizer?: SummarizerOptions;
};

function canonicalize(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
    }
    return url.toString();
  } catch {
    return null;
  }
}

function validArticleDate(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.valueOf()) ? null : parsed.toISOString();
}

export async function collectNews(db: DatabaseSync, options: CollectorOptions = {}): Promise<CollectionResult> {
  const now = options.now ?? new Date();
  const freshnessHours = options.freshnessHours ?? 24;
  const cutoff = now.getTime() - freshnessHours * 60 * 60 * 1000;
  const fetchImpl = options.fetchImpl ?? fetch;
  const sources = db.prepare(`SELECT id, name, feed_url, source_type, trust_weight
    FROM sources WHERE enabled = 1 AND feed_url IS NOT NULL ORDER BY name`).all() as SourceRow[];
  const run = db.prepare(`INSERT INTO collection_runs (started_at_utc, status) VALUES (?, 'running')`)
    .run(now.toISOString());
  const runId = Number(run.lastInsertRowid);
  let itemsFound = 0;
  let itemsEligible = 0;
  let inserted = 0;
  let updated = 0;
  let rejected = 0;
  let sourcesSucceeded = 0;
  const sourceErrors: CollectionResult['sourceErrors'] = [];

  const insertArticle = db.prepare(`INSERT INTO articles
    (source_id, title, canonical_url, original_url, published_at_utc, published_at_raw,
     timestamp_status, first_seen_at_utc, summary, relevance_score, topic, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'verified', ?, ?, ?, ?, 'eligible', ?, ?)
    ON CONFLICT(canonical_url) DO UPDATE SET
      source_id = excluded.source_id,
      title = excluded.title,
      original_url = excluded.original_url,
      published_at_utc = excluded.published_at_utc,
      published_at_raw = excluded.published_at_raw,
      timestamp_status = excluded.timestamp_status,
      summary = excluded.summary,
      ai_summary = CASE WHEN excluded.title <> articles.title OR COALESCE(excluded.summary, '') <> COALESCE(articles.summary, '') THEN NULL ELSE articles.ai_summary END,
      summary_status = CASE WHEN excluded.title <> articles.title OR COALESCE(excluded.summary, '') <> COALESCE(articles.summary, '') THEN 'pending' ELSE articles.summary_status END,
      summary_model = CASE WHEN excluded.title <> articles.title OR COALESCE(excluded.summary, '') <> COALESCE(articles.summary, '') THEN NULL ELSE articles.summary_model END,
      summary_generated_at = CASE WHEN excluded.title <> articles.title OR COALESCE(excluded.summary, '') <> COALESCE(articles.summary, '') THEN NULL ELSE articles.summary_generated_at END,
      relevance_score = excluded.relevance_score,
      topic = excluded.topic,
      status = 'eligible',
      updated_at = excluded.updated_at`);
  const existsArticle = db.prepare('SELECT id FROM articles WHERE canonical_url = ?');
  const insertRunSource = db.prepare(`INSERT INTO run_sources
    (run_id, source_id, status, items_found, error_message, checked_at_utc) VALUES (?, ?, ?, ?, ?, ?)`);

  for (const source of sources) {
    const checkedAt = new Date().toISOString();
    try {
      const response = await fetchImpl(source.feed_url, {
        headers: { 'user-agent': 'SaaSSoftwareNewsScheduler/0.1 (+local feed reader)', accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' },
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const feedText = await response.text();
      const feed = await parser.parseString(feedText);
      let sourceFound = 0;

      for (const item of feed.items) {
        sourceFound++;
        itemsFound++;
        const title = String(item.title ?? '').trim();
        const rawUrl = typeof item.link === 'string' ? item.link : '';
        const canonicalUrl = canonicalize(rawUrl);
        const publishedRaw = typeof item.isoDate === 'string' ? item.isoDate : typeof item.pubDate === 'string' ? item.pubDate : '';
        const publishedAt = validArticleDate(publishedRaw);
        const summary = String(item.contentSnippet ?? item.summary ?? item.content ?? '').replace(/\s+/g, ' ').trim().slice(0, 4000);
        const relevance = publishedAt
          ? rankArticle({ title, summary, publishedAt, sourceWeight: source.trust_weight }, now)
          : null;
        const futureAllowance = now.getTime() + 5 * 60 * 1000;

        if (!title || !canonicalUrl || !publishedAt || Date.parse(publishedAt) < cutoff || Date.parse(publishedAt) > futureAllowance || !relevance) {
          rejected++;
          continue;
        }

        const wasPresent = existsArticle.get(canonicalUrl) !== undefined;
        const timestamp = now.toISOString();
        insertArticle.run(source.id, title, canonicalUrl, rawUrl, publishedAt, publishedRaw,
          timestamp, summary || null, relevance.score, relevance.topic, timestamp, timestamp);
        if (wasPresent) updated++;
        else inserted++;
        itemsEligible++;
      }

      sourcesSucceeded++;
      insertRunSource.run(runId, source.id, 'succeeded', sourceFound, null, checkedAt);
      db.prepare('UPDATE sources SET last_checked_at = ? WHERE id = ?').run(checkedAt, source.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      sourceErrors.push({ source: source.name, error: message });
      insertRunSource.run(runId, source.id, 'failed', 0, message.slice(0, 1000), checkedAt);
    }
  }

  const intelligence = refreshArticleIntelligence(db, now, freshnessHours);
  const summaries = await summarizePendingArticles(db, { ...options.summarizer, now, freshnessHours });
  const status: CollectionResult['status'] = sourcesSucceeded === 0 ? 'failed' : sourceErrors.length ? 'partial' : 'succeeded';
  const finishedAt = new Date().toISOString();
  db.prepare(`UPDATE collection_runs SET finished_at_utc = ?, status = ?, sources_checked = ?,
    items_found = ?, items_eligible = ?, error_summary = ? WHERE id = ?`).run(
    finishedAt, status, sources.length, itemsFound, itemsEligible,
    sourceErrors.length ? sourceErrors.map((e) => `${e.source}: ${e.error}`).join('; ').slice(0, 2000) : null,
    runId,
  );

  return {
    runId, status, sourcesChecked: sources.length, itemsFound, itemsEligible, inserted, updated, rejected,
    sourceErrors, ranked: intelligence.ranked, duplicateCount: intelligence.duplicateCount,
    summariesGenerated: summaries.generated, summariesUnavailable: summaries.unavailable, summaryErrors: summaries.errors,
  };
}
