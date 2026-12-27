import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const schemaPath = fileURLToPath(new URL('./schema.sql', import.meta.url));
const schema = readFileSync(schemaPath, 'utf8');

export function openDatabase(filename = process.env.NEWS_DB_PATH ?? './data/news.sqlite'): DatabaseSync {
  const resolved = filename === ':memory:' ? filename : resolve(filename);
  if (resolved !== ':memory:') mkdirSync(dirname(resolved), { recursive: true });
  const db = new DatabaseSync(resolved);
  db.exec('PRAGMA foreign_keys = ON;');
  if (resolved !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(schema);
  ensureColumn(db, 'articles', 'ai_summary', 'TEXT');
  ensureColumn(db, 'articles', 'summary_status', "TEXT NOT NULL DEFAULT 'pending'");
  ensureColumn(db, 'articles', 'summary_model', 'TEXT');
  ensureColumn(db, 'articles', 'summary_generated_at', 'TEXT');
  ensureColumn(db, 'articles', 'relevance_reasons', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, 'articles', 'duplicate_of', 'INTEGER');
  ensureColumn(db, 'articles', 'duplicate_similarity', 'REAL NOT NULL DEFAULT 0');
  ensureColumn(db, 'articles', 'duplicate_group', 'TEXT');
  return db;
}

function ensureColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!columns.some((item) => item.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}
