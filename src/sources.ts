import type { DatabaseSync } from 'node:sqlite';

export const configuredSources = [
  {
    name: 'The New Stack',
    baseUrl: 'https://thenewstack.io/',
    feedUrl: 'https://thenewstack.io/feed/',
    sourceType: 'rss' as const,
    trustWeight: 1.15,
  },
  {
    name: 'AWS What’s New',
    baseUrl: 'https://aws.amazon.com/new/',
    feedUrl: 'https://aws.amazon.com/about-aws/whats-new/recent/feed/',
    sourceType: 'rss' as const,
    trustWeight: 1.1,
  },
  {
    name: 'InfoQ',
    baseUrl: 'https://www.infoq.com/',
    feedUrl: 'https://feed.infoq.com/',
    sourceType: 'rss' as const,
    trustWeight: 1.1,
  },
  {
    name: 'The Register — Software',
    baseUrl: 'https://www.theregister.com/software/',
    feedUrl: 'https://www.theregister.com/software/headlines.atom',
    sourceType: 'atom' as const,
    trustWeight: 1.05,
  },
];

export function seedSources(db: DatabaseSync, now = new Date()): number {
  const timestamp = now.toISOString();
  const find = db.prepare('SELECT id FROM sources WHERE name = ?');
  const insert = db.prepare(`INSERT INTO sources
    (name, base_url, feed_url, source_type, enabled, trust_weight, created_at, updated_at)
    VALUES (?, ?, ?, ?, 1, ?, ?, ?)`);
  const update = db.prepare(`UPDATE sources SET base_url = ?, feed_url = ?, source_type = ?,
    enabled = 1, trust_weight = ?, updated_at = ? WHERE id = ?`);
  let count = 0;
  for (const source of configuredSources) {
    const existing = find.get(source.name) as { id: number } | undefined;
    if (existing) update.run(source.baseUrl, source.feedUrl, source.sourceType, source.trustWeight, timestamp, existing.id);
    else insert.run(source.name, source.baseUrl, source.feedUrl, source.sourceType, source.trustWeight, timestamp, timestamp);
    count++;
  }
  return count;
}
