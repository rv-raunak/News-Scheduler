PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sources (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  base_url TEXT NOT NULL,
  feed_url TEXT,
  source_type TEXT NOT NULL CHECK (source_type IN ('rss', 'atom', 'api', 'newsroom')),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  trust_weight REAL NOT NULL DEFAULT 1.0 CHECK (trust_weight >= 0),
  last_checked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS articles (
  id INTEGER PRIMARY KEY,
  source_id INTEGER REFERENCES sources(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  canonical_url TEXT NOT NULL UNIQUE,
  original_url TEXT NOT NULL,
  author TEXT,
  published_at_utc TEXT,
  published_at_raw TEXT,
  timestamp_status TEXT NOT NULL DEFAULT 'unavailable'
    CHECK (timestamp_status IN ('verified', 'inferred', 'unavailable')),
  first_seen_at_utc TEXT NOT NULL,
  summary TEXT,
  ai_summary TEXT,
  summary_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (summary_status IN ('pending', 'generated', 'unavailable', 'failed')),
  summary_model TEXT,
  summary_generated_at TEXT,
  relevance_score REAL NOT NULL DEFAULT 0 CHECK (relevance_score >= 0),
  relevance_reasons TEXT NOT NULL DEFAULT '[]',
  duplicate_of INTEGER,
  duplicate_similarity REAL NOT NULL DEFAULT 0 CHECK (duplicate_similarity >= 0 AND duplicate_similarity <= 1),
  duplicate_group TEXT,
  topic TEXT,
  content_fingerprint TEXT,
  status TEXT NOT NULL DEFAULT 'eligible'
    CHECK (status IN ('eligible', 'filtered', 'expired', 'error')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_articles_published_at
  ON articles(published_at_utc DESC);
CREATE INDEX IF NOT EXISTS idx_articles_status_seen
  ON articles(status, first_seen_at_utc DESC);
CREATE INDEX IF NOT EXISTS idx_articles_topic
  ON articles(topic, published_at_utc DESC);

CREATE TABLE IF NOT EXISTS collection_runs (
  id INTEGER PRIMARY KEY,
  started_at_utc TEXT NOT NULL,
  finished_at_utc TEXT,
  status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'partial', 'failed')),
  sources_checked INTEGER NOT NULL DEFAULT 0,
  items_found INTEGER NOT NULL DEFAULT 0,
  items_eligible INTEGER NOT NULL DEFAULT 0,
  error_summary TEXT
);

CREATE TABLE IF NOT EXISTS run_sources (
  run_id INTEGER NOT NULL REFERENCES collection_runs(id) ON DELETE CASCADE,
  source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('succeeded', 'failed', 'skipped')),
  items_found INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  checked_at_utc TEXT NOT NULL,
  PRIMARY KEY (run_id, source_id)
);

CREATE TABLE IF NOT EXISTS deliveries (
  id INTEGER PRIMARY KEY,
  run_id INTEGER NOT NULL REFERENCES collection_runs(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'failed')),
  delivered_at_utc TEXT,
  external_ref TEXT,
  error_message TEXT
);

CREATE TABLE IF NOT EXISTS delivery_articles (
  delivery_id INTEGER NOT NULL REFERENCES deliveries(id) ON DELETE CASCADE,
  article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  PRIMARY KEY (delivery_id, article_id)
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);
