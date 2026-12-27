import 'dotenv/config';
import { openDatabase } from './db.js';
import { collectNews } from './collector.js';
import { seedSources } from './sources.js';

const db = openDatabase();
seedSources(db);
try {
  const result = await collectNews(db);
  console.log(JSON.stringify(result, null, 2));
  if (result.status === 'failed') process.exitCode = 1;
} finally {
  db.close();
}
