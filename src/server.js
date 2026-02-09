const express = require('express');
const rateLimit = require('express-rate-limit');
const axios = require('axios');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// IMPORTANT : clé Firecrawl (à mettre en variable d'env en prod)
// Pour du rapide en dev, on lit aussi depuis process.env,
// mais tu peux la hardcoder ici si tu acceptes de la garder dans le code.
const FIRECRAWL_API_KEY =
  process.env.FIRECRAWL_API_KEY ||
  'fc-cfe71f4ea2ca4b5a977eee0b18eb7435';

if (!FIRECRAWL_API_KEY) {
  console.warn('FIRECRAWL_API_KEY manquante, les recherches Carrefour vont échouer.');
}

// En prod derrière Render / proxy
app.set('trust proxy', 1);

app.use(express.json());

// Rate limiting basique
const searchLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false
});

// Cache en mémoire (clé -> { products, lastUpdatedMs })
const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const STALE_IF_ERROR_MS = 24 * 60 * 60 * 1000;
const memoryCache = new Map();

function getCacheKey({ keyword, zone, page }) {
  return `carrefour:${(zone || '').trim().toLowerCase()}:${keyword
    .trim()
    .toLowerCase()}:${Number(page) || 1}`;
}

function readFromCache({ keyword, zone, page }, { allowStaleIfError = false } = {}) {
  const key = getCacheKey({ keyword, zone, page });
  const entry = memoryCache.get(key);
  if (!entry) return null;

  const now = Date.now();
  const age = now - entry.lastUpdatedMs;
  const isFresh = age <= FIFTEEN_MINUTES_MS;
  const isStaleButAllowed = allowStaleIfError && age <= STALE_IF_ERROR_MS;

  if (!isFresh && !isStaleButAllowed) return null;

  return {
    products: entry.products,
    lastUpdated: new Date(entry.lastUpdatedMs).toISOString(),
    stale: !isFresh
  };
}

function writeToCache({ keyword, zone, page }, products) {
  const key = getCacheKey({ keyword, zone, page });
  const now = Date.now();
  memoryCache.set(key, { products, lastUpdatedMs: now });
  return {
    products,
    lastUpdated: new Date(now).toISOString(),
    stale: false
  };
}

// Normalisation vers ton format cible
function normalizeCarrefourProduct(raw) {
  const nowIso = new Date().toISOString();
  return {
    id: String(raw.id || raw.sku || raw.code || ''),
    store: 'carrefour',
    title: raw.name || raw.title || '',
    brand: raw.brand || undefined,
    price: Number(raw.price || raw.unit_price || 0),
    currency: 'AED',
    image: raw.image || raw.image_url || undefined,
    promo: raw.promo_text || raw.promotion || undefined,
    available: raw.available !== undefined ? Boolean(raw.available) : undefined,
    url: raw.url || raw.product_url || undefined,
    lastUpdated: nowIso
  };
}

async function searchCarrefourWithFirecrawl(keyword) {
  const cleanKeyword = (keyword || '').trim().toLowerCase();

  const searchUrl = `https://www.carrefouruae.com/mafuae/en/search?keyword=${encodeURIComponent(
    cleanKeyword
  )}`;

  const extractPrompt = `Extract ALL visible product listings from this Carrefour UAE grocery store search results page for "${cleanKeyword}". For each product, get the full name (including brand and size/weight), the price in AED, the image URL, the link to the product page, and any promotion or discount text. Return an array of products.`;

  const extractSchema = {
    type: 'object',
    properties: {
      products: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            brand: { type: 'string' },
            price: { type: 'number' },
            original_price: { type: 'number' },
            image_url: { type: 'string' },
            product_url: { type: 'string' },
            promotion: { type: 'string' },
            in_stock: { type: 'boolean' },
            size: { type: 'string' }
          },
          required: ['name', 'price']
        }
      }
    },
    required: ['products']
  };

  const response = await axios.post(
    'https://api.firecrawl.dev/v1/scrape',
    {
      url: searchUrl,
      formats: ['extract'],
      extract: {
        schema: extractSchema,
        prompt: extractPrompt
      },
      waitFor: 5000
    },
    {
      timeout: 30000,
      headers: {
        Authorization: `Bearer ${FIRECRAWL_API_KEY}`,
        'Content-Type': 'application/json'
      }
    }
  );

  const data = response.data;
  const extracted = data?.data?.extract || data?.extract;
  const rawProducts = Array.isArray(extracted?.products)
    ? extracted.products
    : [];

  const nowIso = new Date().toISOString();

  return rawProducts
    .filter((p) => p && typeof p.name === 'string' && p.price > 0)
    .map((p, index) =>
      normalizeCarrefourProduct({
        id: `carrefour-${Date.now()}-${index}`,
        name: p.name,
        brand: p.brand,
        price: p.price,
        image_url: p.image_url,
        promo_text:
          p.promotion ||
          (p.original_price && p.original_price > p.price
            ? `Was ${p.original_price} AED`
            : undefined),
        available: p.in_stock !== false,
        url: p.product_url || searchUrl,
        lastUpdated: nowIso
      })
    );
}

// Servir la page statique
app.use(express.static(path.join(__dirname, '../public')));

// Endpoint de recherche simple, Carrefour uniquement
app.get('/api/search', searchLimiter, async (req, res) => {
  const keyword = (req.query.q || '').toString().trim();
  const zone = (req.query.zone || '').toString().trim() || 'Dubai';
  const page = Number(req.query.page) || 1;

  if (!keyword) {
    return res.status(400).json({ error: 'Le paramètre q (keyword) est requis.' });
  }

  // 1) Cache frais
  const cached = readFromCache({ keyword, zone, page });
  if (cached && !cached.stale) {
    return res.json({
      products: cached.products,
      meta: {
        fromCache: true,
        partial: false,
        store: 'carrefour',
        lastUpdated: cached.lastUpdated
      }
    });
  }

  let products = [];
  let error = null;

  try {
    products = await searchCarrefourWithFirecrawl(keyword);
    writeToCache({ keyword, zone, page }, products);
  } catch (e) {
    console.error('Erreur Firecrawl/Carrefour', e.message || e);
    error = 'CARREFOUR_UNAVAILABLE';
    // 2) Si erreur, on essaie d’utiliser du stale-if-error
    const stale = readFromCache({ keyword, zone, page }, { allowStaleIfError: true });
    if (stale) {
      return res.json({
        products: stale.products,
        meta: {
          fromCache: true,
          partial: true,
          store: 'carrefour',
          lastUpdated: stale.lastUpdated,
          error
        }
      });
    }
  }

  return res.json({
    products,
    meta: {
      fromCache: false,
      partial: !!error,
      store: 'carrefour',
      error
    }
  });
});

app.listen(PORT, () => {
  console.log(`Search API Carrefour + Firecrawl sur le port ${PORT}`);
});

