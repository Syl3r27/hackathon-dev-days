import { readFileSync, writeFileSync, existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_FILE = join(__dirname, '..', 'relife-db.local');

function loadStore() {
  try {
    if (existsSync(DB_FILE)) {
      const parsed = JSON.parse(readFileSync(DB_FILE, 'utf8'));
      return {
        users: Array.isArray(parsed.users) ? parsed.users : [],
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : []
      };
    }
  } catch (err) {
    console.warn('[ReLife AI] Failed to read local fallback store, starting fresh:', err.message);
  }
  return { users: [], sessions: [] };
}

const store = loadStore();

export function saveStore() {
  try {
    writeFileSync(DB_FILE, JSON.stringify(store, null, 2), 'utf8');
  } catch (err) {
    console.warn('[ReLife AI] Failed to persist local fallback store:', err.message);
  }
}

export function getLocalStore() {
  return store;
}
