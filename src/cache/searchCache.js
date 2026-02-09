const fs = require('fs');
const path = require('path');

// Cache persistant basé sur un fichier JSON.
// Structure logique équivalente à une table `search_cache`.
const DATA_DIR = path.join(__dirname, '../../data');
const DB_PATH = path.join(DATA_DIR, 'search_cache.json');

function ensureDataFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_PATH)) {
    fs.writeFileSync(DB_PATH, JSON.stringify({ entries: [] }, null, 2), 'utf8');
  }
}

function readDb() {
  ensureDataFile();
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.entries)) {
      return { entries: [] };
    }
    return parsed;
  } catch {
    return { entries: [] };
  }
}

function writeDb(db) {
  ensureDataFile();
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf8');
}

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const STALE_IF_ERROR_MS = 24 * 60 * 60 * 1000;

function getCacheKey({ store, zone, keyword, page }) {
  return { store, zone, keyword: keyword.trim().toLowerCase(), page: Number(page) || 1 };
}

function getCachedResults({ store, zone, keyword, page }, { allowStaleIfError = false } = {}) {
  const now = Date.now();
  const { store: s, zone: z, keyword: k, page: p } = getCacheKey({ store, zone, keyword, page });

  return new Promise((resolve, reject) => {
    try {
      const db = readDb();
      const row =
        db.entries.find(
          (e) => e.store === s && e.zone === z && e.keyword === k && e.page === p
        ) || null;

      if (!row) return resolve(null);

      const age = now - row.lastUpdated;
      const isFresh = age <= FIFTEEN_MINUTES_MS;
      const isStaleButAllowed = allowStaleIfError && age <= STALE_IF_ERROR_MS;

      if (!isFresh && !isStaleButAllowed) {
        return resolve(null);
      }

      resolve({
        products: row.products || [],
        lastUpdated: new Date(row.lastUpdated).toISOString(),
        stale: !isFresh
      });
    } catch (err) {
      // On ne fait jamais échouer la requête à cause du cache.
      return reject(err);
    }
  });
}

function setCachedResults({ store, zone, keyword, page }, products) {
  const now = Date.now();
  const { store: s, zone: z, keyword: k, page: p } = getCacheKey({ store, zone, keyword, page });

  return new Promise((resolve, reject) => {
    try {
      const db = readDb();
      const idx = db.entries.findIndex(
        (e) => e.store === s && e.zone === z && e.keyword === k && e.page === p
      );

      const row = {
        store: s,
        zone: z,
        keyword: k,
        page: p,
        products,
        lastUpdated: now
      };

      if (idx === -1) {
        db.entries.push(row);
      } else {
        db.entries[idx] = row;
      }

      writeDb(db);

      resolve({
        products,
        lastUpdated: new Date(now).toISOString(),
        stale: false
      });
    } catch (err) {
      return reject(err);
    }
  });
}

module.exports = {
  getCachedResults,
  setCachedResults,
  FIFTEEN_MINUTES_MS,
  STALE_IF_ERROR_MS
};

