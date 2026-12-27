import type { DatabaseSync } from 'node:sqlite';

const stopWords = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'by', 'for', 'from', 'in', 'into', 'is', 'its', 'of', 'on', 'or', 'that',
  'the', 'their', 'to', 'with', 'after', 'new', 'how', 'what', 'why', 'when', 'says', 'said', 'will', 'now', 'more',
]);

const topicRules: Array<{ topic: string; pattern: RegExp; weight: number }> = [
  { topic: 'saas', pattern: /\bsaas\b|software as a service|subscription software/i, weight: 38 },
  { topic: 'security', pattern: /security|vulnerability|cyber|breach|patch|zero.day|exploit/i, weight: 36 },
  { topic: 'developer-tools', pattern: /developer|programming|coding|devops|open source|api\b|sdk\b|software engineering/i, weight: 34 },
  { topic: 'software', pattern: /\bsoftware\b|application|enterprise platform|business platform/i, weight: 32 },
  { topic: 'cloud', pattern: /cloud|aws|azure|google cloud|infrastructure|kubernetes|database/i, weight: 27 },
  { topic: 'ai-software', pattern: /\bai\b|artificial intelligence|machine learning|agentic|inference|model/i, weight: 26 },
  { topic: 'data-platforms', pattern: /data platform|analytics|warehouse|observability|data engineering/i, weight: 24 },
];

const eventPattern = /launch(?:es|ed)?|release(?:s|d)?|announc(?:e|es|ed|ement)|acquir(?:e|es|ed)|rais(?:e|es|ed)|funding|breach|vulnerabilit|general availability|now available/i;

export type ArticleForRanking = {
  title: string;
  summary: string | null;
  publishedAt: string;
  sourceWeight: number;
};

export type Ranking = { topic: string; score: number; reasons: string[] } | null;

export function rankArticle(article: ArticleForRanking, now = new Date()): Ranking {
  const text = `${article.title} ${article.summary ?? ''}`;
  const topic = topicRules.find((rule) => rule.pattern.test(text));
  if (!topic) return null;

  const reasons = [`topic:${topic.topic}`];
  const base = topic.weight;
  const textLengthBonus = Math.min(8, Math.floor(text.length / 180) * 2);
  if (textLengthBonus > 0) reasons.push('source detail');
  const eventBonus = eventPattern.test(text) ? 12 : 0;
  if (eventBonus) reasons.push('concrete event');
  const trustScore = Math.min(10, Math.max(0, article.sourceWeight * 8));
  reasons.push('source quality');
  const ageHours = Math.max(0, (now.getTime() - Date.parse(article.publishedAt)) / 3_600_000);
  const freshnessScore = Math.max(0, 25 * (1 - ageHours / 24));
  reasons.push('recency');
  const score = Math.round(Math.min(100, base + textLengthBonus + eventBonus + trustScore + freshnessScore));
  return { topic: topic.topic, score, reasons };
}

export function titleTokens(title: string): Set<string> {
  return new Set(title.toLocaleLowerCase('en-US')
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 2 && !stopWords.has(word)));
}

export function titleSimilarity(left: string, right: string): number {
  const a = titleTokens(left);
  const b = titleTokens(right);
  if (!a.size || !b.size) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection++;
  const union = a.size + b.size - intersection;
  const jaccard = union ? intersection / union : 0;
  const overlap = intersection / Math.min(a.size, b.size);
  return Math.max(jaccard, overlap >= 0.8 && intersection >= 3 ? overlap * 0.9 : 0);
}

type ArticleRow = {
  id: number;
  title: string;
  summary: string | null;
  published_at_utc: string;
  source_weight: number;
};

export function refreshArticleIntelligence(db: DatabaseSync, now = new Date(), freshnessHours = 24): { ranked: number; duplicateCount: number } {
  const cutoff = new Date(now.getTime() - freshnessHours * 3_600_000).toISOString();
  const rows = db.prepare(`SELECT a.id, a.title, a.summary, a.published_at_utc,
      COALESCE(s.trust_weight, 1) AS source_weight
    FROM articles a LEFT JOIN sources s ON s.id = a.source_id
    WHERE a.status = 'eligible' AND a.published_at_utc >= ?
    ORDER BY a.published_at_utc DESC`).all(cutoff) as ArticleRow[];
  const updateRank = db.prepare(`UPDATE articles SET topic = ?, relevance_score = ?, relevance_reasons = ? WHERE id = ?`);
  const ranked = rows.flatMap((article) => {
    const result = rankArticle({ title: article.title, summary: article.summary, publishedAt: article.published_at_utc, sourceWeight: article.source_weight }, now);
    if (!result) return [];
    updateRank.run(result.topic, result.score, JSON.stringify(result.reasons), article.id);
    return [{ ...article, score: result.score }];
  }).sort((a, b) => b.score - a.score || b.published_at_utc.localeCompare(a.published_at_utc));

  db.prepare(`UPDATE articles SET duplicate_of = NULL, duplicate_similarity = 0, duplicate_group = NULL
    WHERE published_at_utc >= ?`).run(cutoff);
  const primaries: Array<{ id: number; title: string; group: string }> = [];
  const setDuplicate = db.prepare(`UPDATE articles SET duplicate_of = ?, duplicate_similarity = ?, duplicate_group = ? WHERE id = ?`);
  for (const article of ranked) {
    const match = primaries
      .map((primary) => ({ primary, similarity: titleSimilarity(article.title, primary.title) }))
      .filter((candidate) => candidate.similarity >= 0.72)
      .sort((a, b) => b.similarity - a.similarity)[0];
    if (match) {
      setDuplicate.run(match.primary.id, Number(match.similarity.toFixed(3)), match.primary.group, article.id);
    } else {
      const group = `story-${article.id}`;
      primaries.push({ id: article.id, title: article.title, group });
      db.prepare('UPDATE articles SET duplicate_group = ? WHERE id = ?').run(group, article.id);
    }
  }
  return { ranked: ranked.length, duplicateCount: ranked.length - primaries.length };
}
