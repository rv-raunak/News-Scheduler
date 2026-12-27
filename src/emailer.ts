import nodemailer from 'nodemailer';
import type { DatabaseSync } from 'node:sqlite';
import type { Transporter } from 'nodemailer';

export type DigestArticle = {
  id: number;
  title: string;
  url: string;
  publishedAt: string;
  topic: string | null;
  relevanceScore: number;
  summary: string;
  summaryModel: string;
};

export type EmailMessage = { from: string; to: string; subject: string; text: string; html: string };
export type MailSender = { sendMail(message: EmailMessage): Promise<unknown> };

export type EmailConfig = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
  from: string;
  to: string;
};

export function readEmailConfig(env: NodeJS.ProcessEnv = process.env): EmailConfig {
  const missing = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM', 'NEWS_EMAIL_TO']
    .filter((name) => !env[name]?.trim());
  if (missing.length) throw new Error(`Email configuration missing: ${missing.join(', ')}`);
  const port = Number(env.SMTP_PORT ?? 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('SMTP_PORT must be an integer from 1 to 65535');
  const secure = (env.SMTP_SECURE ?? (port === 465 ? 'true' : 'false')).toLowerCase() === 'true';
  return {
    host: env.SMTP_HOST!.trim(), port, secure,
    user: env.SMTP_USER!.trim(), password: env.SMTP_PASSWORD!,
    from: env.SMTP_FROM!.trim(), to: env.NEWS_EMAIL_TO!.trim(),
  };
}

export function createSmtpTransport(config: EmailConfig): Transporter {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.password },
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

export function getTopFive(db: DatabaseSync, now = new Date()): DigestArticle[] {
  const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  return db.prepare(`SELECT id, title, canonical_url AS url, published_at_utc AS publishedAt,
      topic, relevance_score AS relevanceScore, ai_summary AS summary, summary_model AS summaryModel
    FROM articles
    WHERE status = 'eligible' AND duplicate_of IS NULL AND published_at_utc >= ?
      AND ai_summary IS NOT NULL AND summary_status = 'generated'
    ORDER BY relevance_score DESC, published_at_utc DESC LIMIT 5`).all(cutoff) as DigestArticle[];
}

export async function sendTopFiveDigest(
  db: DatabaseSync,
  sender: MailSender,
  config: Pick<EmailConfig, 'from' | 'to'>,
  now = new Date(),
): Promise<{ sent: number; subject: string; messageId?: string }> {
  const articles = getTopFive(db, now);
  if (articles.length !== 5) throw new Error(`Digest requires five current AI summaries; found ${articles.length}`);
  const date = now.toISOString().slice(0, 10);
  const subject = `SaaS & Software News — ${date} (Top 5)`;
  const lines = [subject, `Previous 24 hours · ${now.toISOString()}`, ''];
  for (const [index, article] of articles.entries()) {
    lines.push(`${index + 1}. ${article.title}`, `${article.url}`, `Published ${article.publishedAt} · ${article.topic ?? 'software'} · relevance ${article.relevanceScore}`, article.summary, '');
  }
  const htmlItems = articles.map((article, index) => `<li><h2><a href="${escapeHtml(article.url)}">${escapeHtml(article.title)}</a></h2><p><strong>Published:</strong> ${escapeHtml(article.publishedAt)} · <strong>Topic:</strong> ${escapeHtml(article.topic ?? 'software')} · <strong>Relevance:</strong> ${article.relevanceScore}/100</p><p>${escapeHtml(article.summary)}</p></li>`).join('\n');
  const result = await sender.sendMail({
    from: config.from,
    to: config.to,
    subject,
    text: lines.join('\n'),
    html: `<main><h1>SaaS &amp; Software News</h1><p>Top five stories from the previous 24 hours · ${escapeHtml(now.toISOString())}</p><ol>${htmlItems}</ol><p>Summaries are AI-generated from source feed text. Open the linked source for full reporting.</p></main>`,
  }) as { messageId?: string };
  return { sent: articles.length, subject, messageId: result?.messageId };
}
