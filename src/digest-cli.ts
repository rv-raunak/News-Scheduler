import 'dotenv/config';
import { openDatabase } from './db.js';
import { seedSources } from './sources.js';
import { collectNews } from './collector.js';
import { createSmtpTransport, readEmailConfig, sendTopFiveDigest } from './emailer.js';

const config = readEmailConfig();
if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY is required for scheduled AI summaries');
const db = openDatabase();
seedSources(db);
const transport = createSmtpTransport(config);
try {
  const collection = await collectNews(db);
  if (collection.status === 'failed') throw new Error('Collection failed; email was not sent');
  const result = await sendTopFiveDigest(db, transport, config);
  console.log(JSON.stringify({ collection, email: result }, null, 2));
} finally {
  transport.close();
  db.close();
}
