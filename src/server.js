const express = require('express');
const rateLimit = require('express-rate-limit');
const path = require('path');

const { getCachedResults, setCachedResults } = require('./cache/searchCache');
const carrefourConnector = require('./connectors/carrefourConnector');
const alMayaConnector = require('./connectors/alMayaConnector');
const { getZones, getStoreIdentifiersForZone } = require('./zones/zones');

const app = express();
const PORT = process.env.PORT || 3000;

// Nécessaire derrière un proxy (Render, etc.) pour que express-rate-limit
// puisse utiliser correctement l'en-tête X-Forwarded-For.
app.set('trust proxy', 1);

// Middleware JSON (au cas où on étende plus tard)
app.use(express.json());

// Rate limiting simple par IP pour les recherches
const searchLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30, // 30 requêtes / min / IP
  standardHeaders: true,
  legacyHeaders: false
});

// Servir la page de recherche statique
app.use(express.static(path.join(__dirname, '../public')));

// Endpoint pour récupérer la liste des zones côté frontend
app.get('/api/zones', (req, res) => {
  res.json({ zones: getZones() });
});

// Endpoint de recherche principal
app.get('/api/search', searchLimiter, async (req, res) => {
  const keyword = (req.query.q || '').toString().trim();
  const zone = (req.query.zone || '').toString().trim();
  const page = Number(req.query.page) || 1;

  if (!keyword) {
    return res.status(400).json({ error: 'Le paramètre q (keyword) est requis.' });
  }

  if (!zone) {
    return res.status(400).json({ error: 'Le paramètre zone est requis.' });
  }

  const storeIdentifiers = getStoreIdentifiersForZone(zone);
  if (!storeIdentifiers) {
    return res.status(400).json({ error: `Zone inconnue: ${zone}` });
  }

  // 1. Tentative de lecture cache frais
  try {
    const [carrefourCache, almayaCache] = await Promise.all([
      getCachedResults({ store: 'carrefour', zone, keyword, page }),
      getCachedResults({ store: 'almaya', zone, keyword, page })
    ]);

    const allCachedFresh = [carrefourCache, almayaCache].filter(Boolean).every(c => !c.stale);
    if (carrefourCache || almayaCache) {
      // On renvoie ce qu'on a déjà en cache (partiel possible)
      const products = [
        ...(carrefourCache?.products || []),
        ...(almayaCache?.products || [])
      ];

      if (allCachedFresh) {
        return res.json({
          products,
          meta: {
            fromCache: true,
            partial: !carrefourCache || !almayaCache,
            lastUpdated: {
              carrefour: carrefourCache?.lastUpdated || null,
              almaya: almayaCache?.lastUpdated || null
            }
          }
        });
      }
      // Sinon on renvoie ces données mais on continue la requête réseau ci‑dessous.
    }
  } catch (e) {
    // Le cache ne doit jamais faire échouer la requête
    console.error('Erreur lecture cache', e.message);
  }

  // 2. Appels on-demand aux connecteurs, en parallèle
  let carrefourProducts = [];
  let almayaProducts = [];
  let carrefourError = null;
  let almayaError = null;

  const pageNumber = page;

  await Promise.allSettled([
    (async () => {
      try {
        const products = await carrefourConnector.search(
          keyword,
          zone,
          pageNumber,
          storeIdentifiers
        );
        carrefourProducts = products;
        await setCachedResults({ store: 'carrefour', zone, keyword, page: pageNumber }, products);
      } catch (err) {
        carrefourError = err;
        console.error('Carrefour search failed', err.message || err);
      }
    })(),
    (async () => {
      try {
        const products = await alMayaConnector.search(
          keyword,
          zone,
          pageNumber,
          storeIdentifiers
        );
        almayaProducts = products;
        await setCachedResults({ store: 'almaya', zone, keyword, page: pageNumber }, products);
      } catch (err) {
        almayaError = err;
        console.error('Al Maya search failed', err.message || err);
      }
    })()
  ]);

  // 3. Gestion des cas d’erreur avec stale-if-error
  if (carrefourError || almayaError) {
    try {
      const [carrefourStale, almayaStale] = await Promise.all([
        carrefourProducts.length === 0
          ? getCachedResults({ store: 'carrefour', zone, keyword, page }, { allowStaleIfError: true })
          : Promise.resolve(null),
        almayaProducts.length === 0
          ? getCachedResults({ store: 'almaya', zone, keyword, page }, { allowStaleIfError: true })
          : Promise.resolve(null)
      ]);

      if (carrefourStale && carrefourProducts.length === 0) {
        carrefourProducts = carrefourStale.products;
      }
      if (almayaStale && almayaProducts.length === 0) {
        almayaProducts = almayaStale.products;
      }
    } catch (e) {
      console.error('Erreur lecture cache stale-if-error', e.message);
    }
  }

  const products = [...carrefourProducts, ...almayaProducts];

  if (products.length === 0) {
    return res.json({
      products: [],
      meta: {
        fromCache: false,
        partial: !!(carrefourError || almayaError),
        errors: {
          carrefour: carrefourError ? 'UNAVAILABLE' : null,
          almaya: almayaError ? 'UNAVAILABLE' : null
        }
      }
    });
  }

  res.json({
    products,
    meta: {
      fromCache: false,
      partial: !!(carrefourError || almayaError),
      errors: {
        carrefour: carrefourError ? 'UNAVAILABLE' : null,
        almaya: almayaError ? 'UNAVAILABLE' : null
      }
    }
  });
});

app.listen(PORT, () => {
  console.log(`Search aggregation API en écoute sur le port ${PORT}`);
});

