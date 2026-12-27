import 'dotenv/config';
import { readEmailConfig } from './emailer.js';

const missing: string[] = [];
try {
  readEmailConfig();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  missing.push(message.replace(/^Email configuration missing: /, '').split(', ').join(', '));
}
if (!process.env.OPENAI_API_KEY) missing.push('OPENAI_API_KEY');
if (missing.length) {
  console.error(`Scheduler setup blocked. Configure: ${missing.join(', ')}`);
  process.exitCode = 2;
} else {
  console.log('Email and AI configuration are present. Secret values were not displayed.');
}
