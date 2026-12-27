import 'dotenv/config';
import { createApp } from './app.js';
import { openDatabase } from './db.js';
import { seedSources } from './sources.js';
import { collectNews } from './collector.js';
import { InProcessScheduler } from './scheduler.js';

const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 4317);
const db = openDatabase();
seedSources(db);
const intervalHours = Number(process.env.NEWS_RUN_INTERVAL_HOURS ?? 2);
if (!Number.isFinite(intervalHours) || intervalHours <= 0) throw new Error('NEWS_RUN_INTERVAL_HOURS must be greater than zero');
const scheduler = new InProcessScheduler(() => collectNews(db), intervalHours * 60 * 60 * 1000);
const app = createApp(db, scheduler);

try {
  await app.listen({ host, port });
  app.log.info(`News scheduler API listening at http://${host}:${port}`);
  scheduler.start(true);
} catch (error) {
  app.log.error(error);
  db.close();
  process.exitCode = 1;
}

const shutdown = async () => {
  scheduler.stop();
  await app.close();
  db.close();
};
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
