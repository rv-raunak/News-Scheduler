import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db.js';

describe('SQLite schema', () => {
  it('creates the scheduler tables and indexes', () => {
    const db = openDatabase(':memory:');
    const objects = db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'index')").all();
    const names = new Set(objects.map((row) => String(row.name)));
    expect(names.has('articles')).toBe(true);
    expect(names.has('sources')).toBe(true);
    expect(names.has('collection_runs')).toBe(true);
    expect(names.has('delivery_articles')).toBe(true);
    expect(names.has('idx_articles_published_at')).toBe(true);
    db.close();
  });

  it('enforces unique canonical article URLs', () => {
    const db = openDatabase(':memory:');
    const insert = db.prepare(`INSERT INTO articles
      (title, canonical_url, original_url, first_seen_at_utc, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)`);
    const now = new Date().toISOString();
    insert.run('First', 'https://news.example/item', 'https://news.example/item', now, now, now);
    expect(() => insert.run('Duplicate', 'https://news.example/item', 'https://news.example/item', now, now, now)).toThrow();
    db.close();
  });

  it('enforces foreign keys for run/source records', () => {
    const db = openDatabase(':memory:');
    const now = new Date().toISOString();
    const run = db.prepare(`INSERT INTO collection_runs (started_at_utc, status) VALUES (?, 'running')`).run(now);
    const insert = db.prepare(`INSERT INTO run_sources
      (run_id, source_id, status, checked_at_utc) VALUES (?, ?, 'succeeded', ?)`);
    expect(() => insert.run(Number(run.lastInsertRowid), 999, now)).toThrow();
    db.close();
  });
});
