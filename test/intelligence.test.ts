import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db.js';
import { rankArticle, refreshArticleIntelligence, titleSimilarity } from '../src/intelligence.js';

describe('relevance ranking and duplicate detection', () => {
  it('scores relevant and timely stories higher than older low-signal stories', () => {
    const now = new Date('2026-12-27T06:30:00.000Z');
    const fresh = rankArticle({ title: 'Company launches enterprise software platform', summary: 'New developer release', publishedAt: '2026-12-27T06:00:00.000Z', sourceWeight: 1.1 }, now);
    const old = rankArticle({ title: 'Cloud software report', summary: null, publishedAt: '2026-12-26T07:00:00.000Z', sourceWeight: 1 }, now);
    expect(fresh).not.toBeNull();
    expect(fresh!.score).toBeGreaterThan(old!.score);
    expect(fresh!.score).toBeLessThanOrEqual(100);
    expect(fresh!.reasons).toContain('concrete event');
  });

  it('detects reordered near-duplicate headlines and separates distinct stories', () => {
    expect(titleSimilarity('Cloudflare launches Infire Rust inference engine for AI', 'Cloudflare releases Infire inference engine written in Rust for AI')).toBeGreaterThanOrEqual(0.72);
    expect(titleSimilarity('Cloudflare launches Infire Rust inference engine', 'MongoDB adds vector search to Atlas database')).toBeLessThan(0.72);
  });

  it('keeps the highest-ranked story as primary and records duplicate links', () => {
    const db = openDatabase(':memory:');
    const insert = db.prepare(`INSERT INTO articles
      (title, canonical_url, original_url, published_at_utc, timestamp_status, first_seen_at_utc,
       summary, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'verified', ?, ?, 'eligible', ?, ?)`);
    const now = new Date('2026-12-27T06:30:00.000Z');
    const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000).toISOString();
    const add = (title: string, slug: string, time: string, summary: string) => insert.run(title, `https://news.example/${slug}`, `https://news.example/${slug}`, time, time, summary, time, time);
    add('Cloudflare launches Infire Rust inference engine for AI', 'infire-a', at(20), 'Cloudflare launches an inference engine for AI workloads.');
    add('Cloudflare releases Infire inference engine written in Rust for AI', 'infire-b', at(10), 'Cloudflare releases its Rust engine.');
    add('MongoDB adds vector search to Atlas database', 'mongodb', at(5), 'A database feature announcement.');
    const result = refreshArticleIntelligence(db, now);
    expect(result.ranked).toBe(3);
    expect(result.duplicateCount).toBe(1);
    const rows = db.prepare('SELECT id, title, relevance_score, duplicate_of FROM articles ORDER BY id').all();
    const duplicate = rows.find((row) => row.duplicate_of !== null);
    const primary = rows.find((row) => row.id === duplicate?.duplicate_of);
    expect(primary?.title).toContain('Infire');
    expect(duplicate?.title).toContain('Infire');
    expect(rows.filter((row) => row.duplicate_of !== null)).toHaveLength(1);
    expect(rows.find((row) => String(row.title).startsWith('MongoDB'))?.duplicate_of).toBeNull();
    expect(rows.every((row) => Number(row.relevance_score) > 0)).toBe(true);
    db.close();
  });
});
