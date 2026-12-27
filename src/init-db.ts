import { openDatabase } from './db.js';

const db = openDatabase();
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
db.close();
console.log(`Database initialized. Tables: ${tables.map((row) => String(row.name)).join(', ')}`);
