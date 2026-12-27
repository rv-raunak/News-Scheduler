import 'dotenv/config';
import { openDatabase } from './db.js';
import { summarizePendingArticles } from './summarizer.js';

const db = openDatabase();
try {
  const result = await summarizePendingArticles(db);
  console.log(JSON.stringify(result, null, 2));
  if (result.failed) process.exitCode = 1;
} finally {
  db.close();
}
