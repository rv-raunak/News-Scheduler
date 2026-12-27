import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db.js';
import { collectNews } from '../src/collector.js';
import { seedSources } from '../src/sources.js';

const now = new Date('2026-12-27T06:30:00.000Z');
const feedXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Test feed</title><link>https://feed.example/</link><description>Test</description>
<item><title>Enterprise cloud platform ships software update</title><link>https://articles.example/recent?utm_source=rss</link><pubDate>Sun, 27 Dec 2026 05:00:00 GMT</pubDate><description>Cloud platform release for developers.</description></item>
<item><title>Exactly at 24 hour cutoff: software update</title><link>https://articles.example/boundary</link><pubDate>Sat, 26 Dec 2026 06:30:00 GMT</pubDate><description>Software release.</description></item>
<item><title>Old software announcement</title><link>https://articles.example/old</link><pubDate>Sat, 26 Dec 2026 06:29:59 GMT</pubDate><description>Software.</description></item>
<item><title>Restaurant opens downtown</title><link>https://articles.example/irrelevant</link><pubDate>Sun, 27 Dec 2026 05:30:00 GMT</pubDate><description>Dining and hospitality.</description></item>
<item><title>Developer tool release with bad link</title><link>javascript:alert(1)</link><pubDate>Sun, 27 Dec 2026 05:30:00 GMT</pubDate><description>Developer software tool.</description></item>
<item><title>Future cloud software feature</title><link>https://articles.example/future</link><pubDate>Sun, 27 Dec 2026 06:40:00 GMT</pubDate><description>Cloud release.</description></item>
<item><title>Undated developer software post</title><link>https://articles.example/undated</link><description>Developer software.</description></item>
</channel></rss>`;

function setupDb() {
  const db = openDatabase(':memory:');
  seedSources(db, now);
  db.prepare("UPDATE sources SET enabled = 0 WHERE name <> 'The New Stack'").run();
  return db;
}

describe('RSS collection and 24-hour filter', () => {
  it('stores only relevant, valid, fresh article URLs and records the run', async () => {
    const db = setupDb();
    const result = await collectNews(db, {
      now,
      fetchImpl: async () => new Response(feedXml, { status: 200, headers: { 'content-type': 'application/rss+xml' } }),
    });
    expect(result.status).toBe('succeeded');
    expect(result.itemsFound).toBe(7);
    expect(result.itemsEligible).toBe(2);
    expect(result.inserted).toBe(2);
    expect(result.rejected).toBe(5);
    const rows = db.prepare('SELECT title, canonical_url, published_at_utc FROM articles ORDER BY title').all();
    expect(rows).toHaveLength(2);
    expect(rows.some((row) => row.canonical_url === 'https://articles.example/recent')).toBe(true);
    expect(rows.some((row) => row.canonical_url === 'https://articles.example/boundary')).toBe(true);
    expect(db.prepare('SELECT status FROM collection_runs WHERE id = ?').get(result.runId)?.status).toBe('succeeded');
    db.close();
  });

  it('upserts repeated article URLs instead of creating duplicates', async () => {
    const db = setupDb();
    const fetchImpl = async () => new Response(feedXml, { status: 200 });
    const first = await collectNews(db, { now, fetchImpl });
    const second = await collectNews(db, { now, fetchImpl });
    expect(first.inserted).toBe(2);
    expect(second.inserted).toBe(0);
    expect(second.updated).toBe(2);
    expect(db.prepare('SELECT COUNT(*) AS count FROM articles').get()?.count).toBe(2);
    db.close();
  });

  it('records source failures without claiming a successful collection', async () => {
    const db = setupDb();
    const result = await collectNews(db, { now, fetchImpl: async () => { throw new Error('offline'); } });
    expect(result.status).toBe('failed');
    expect(result.sourceErrors).toEqual([{ source: 'The New Stack', error: 'offline' }]);
    expect(db.prepare('SELECT status FROM collection_runs WHERE id = ?').get(result.runId)?.status).toBe('failed');
    expect(db.prepare('SELECT status FROM run_sources WHERE run_id = ?').get(result.runId)?.status).toBe('failed');
    db.close();
  });
});
