import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db.js';
import { getTopFive, readEmailConfig, sendTopFiveDigest, type EmailMessage } from '../src/emailer.js';

const now = new Date('2026-12-27T06:30:00.000Z');

function seededDigestDb(count = 5) {
  const db = openDatabase(':memory:');
  const insert = db.prepare(`INSERT INTO articles (title, canonical_url, original_url, published_at_utc,
    timestamp_status, first_seen_at_utc, ai_summary, summary_status, summary_model,
    relevance_score, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'verified', ?, ?, 'generated', 'test-model', ?, 'eligible', ?, ?)`);
  for (let i = 0; i < count; i++) {
    const publishedAt = new Date(now.getTime() - i * 60_000).toISOString();
    insert.run(`Software launch ${i + 1}`, `https://news.example/${i + 1}`, `https://news.example/${i + 1}`,
      publishedAt, publishedAt, `AI summary ${i + 1}`, 90 - i, publishedAt, publishedAt);
  }
  return db;
}

describe('top-five email digest', () => {
  it('selects five unique current articles by score and sends direct links plus summaries', async () => {
    const db = seededDigestDb(6);
    db.prepare('UPDATE articles SET duplicate_of = 1 WHERE id = 6').run();
    let sent: EmailMessage | undefined;
    const result = await sendTopFiveDigest(db, { sendMail: async (message) => { sent = message; return { messageId: 'test-message' }; } },
      { from: 'digest@example.com', to: 'reader@example.com' }, now);
    expect(result.sent).toBe(5);
    expect(result.messageId).toBe('test-message');
    expect(sent?.subject).toContain('Top 5');
    expect(sent?.text).toContain('https://news.example/1');
    expect(sent?.html).toContain('AI summary 1');
    expect(getTopFive(db, now)).toHaveLength(5);
    db.close();
  });

  it('refuses to send if five current AI summaries are not available', async () => {
    const db = seededDigestDb(4);
    await expect(sendTopFiveDigest(db, { sendMail: async () => ({}) },
      { from: 'digest@example.com', to: 'reader@example.com' }, now)).rejects.toThrow('requires five current AI summaries');
    db.close();
  });

  it('escapes source-controlled HTML content in the email', async () => {
    const db = seededDigestDb();
    db.prepare("UPDATE articles SET title = '<script>alert(1)</script>' WHERE id = 1").run();
    let sent: EmailMessage | undefined;
    await sendTopFiveDigest(db, { sendMail: async (message) => { sent = message; return {}; } },
      { from: 'digest@example.com', to: 'reader@example.com' }, now);
    expect(sent?.html).not.toContain('<script>');
    expect(sent?.html).toContain('&lt;script&gt;');
    db.close();
  });

  it('validates SMTP configuration and infers TLS from port 465', () => {
    const config = readEmailConfig({
      SMTP_HOST: 'smtp.example.com', SMTP_PORT: '465', SMTP_USER: 'user', SMTP_PASSWORD: 'secret',
      SMTP_FROM: 'from@example.com', NEWS_EMAIL_TO: 'to@example.com',
    });
    expect(config.secure).toBe(true);
    expect(config.to).toBe('to@example.com');
    expect(() => readEmailConfig({})).toThrow('SMTP_HOST');
  });
});
