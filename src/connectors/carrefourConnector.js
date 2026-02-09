const axios = require('axios');
const cheerio = require('cheerio');

// Normalisation vers le format produit commun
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
    sizeValue: raw.size_value ? Number(raw.size_value) : undefined,
    sizeUnit: raw.size_unit || undefined,
    packCount: raw.pack_count ? Number(raw.pack_count) : undefined,
    lastUpdated: nowIso
  };
}

async function search(keyword, zone, page, storeIdentifiers) {
  // Recherche "live" en scrappant la page de résultats Carrefour UAE.
  // ATTENTION : ce scraping repose sur la structure actuelle du site et
  // peut casser si le HTML change. À valider / ajuster avec les sélecteurs
  // exacts après inspection dans le navigateur.

  const pageNumber = Number(page) || 1;

  try {
    const baseUrl =
      process.env.CARREFOUR_SEARCH_URL ||
      'https://www.carrefouruae.com/mafuae/en/search';

    const response = await axios.get(baseUrl, {
      params: {
        q: keyword,
        page: pageNumber
        // TODO: si l'API supporte un identifiant de magasin/entrepôt :
        // storeId: storeIdentifiers?.carrefour
      },
      timeout: 10000,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; DubaiGrocerySearchBot/1.0; +https://example.com)'
      }
    });

    const html = response.data;
    const $ = cheerio.load(html);

    const products = [];

    // Heuristique : beaucoup de sites e‑commerce utilisent des cartes produits
    // avec des classes du type ".product-card", ".product-item", etc.
    // On essaie plusieurs sélecteurs possibles, que tu pourras affiner.
    const productSelectors = [
      '.product-grid .product-item',
      '.product-list .product-item',
      '.product-card',
      '[data-product-id]'
    ];

    let items = [];
    for (const sel of productSelectors) {
      items = $(sel).toArray();
      if (items.length > 0) break;
    }

    for (const el of items) {
      const node = $(el);

      const title =
        node.find('.product-title, .product-item-name, .title').first().text().trim() ||
        node.attr('data-name') ||
        '';

      const brand =
        node.find('.product-brand, .brand').first().text().trim() || undefined;

      const priceText =
        node
          .find('.price, .product-price, [data-price]')
          .first()
          .text()
          .replace(/[^\d.,]/g, '') || node.attr('data-price');

      let price = 0;
      if (priceText) {
        const normalized = priceText.replace(',', '.');
        const parsed = parseFloat(normalized);
        if (!isNaN(parsed)) price = parsed;
      }

      const image =
        node.find('img').attr('data-src') ||
        node.find('img').attr('src') ||
        undefined;

      const promo =
        node.find('.badge-promo, .promo, .discount').first().text().trim() ||
        undefined;

      const urlPath =
        node.find('a').attr('href') ||
        node.attr('data-url') ||
        '';

      const url =
        urlPath && !urlPath.startsWith('http')
          ? `https://www.carrefouruae.com${urlPath}`
          : urlPath || undefined;

      const id =
        node.attr('data-product-id') ||
        node.attr('data-sku') ||
        (url && url.split('/').filter(Boolean).pop()) ||
        title;

      const normalized = normalizeCarrefourProduct({
        id,
        name: title,
        brand,
        price,
        image_url: image,
        promo_text: promo,
        available: true,
        url
      });

      if (normalized.title && normalized.price >= 0) {
        products.push(normalized);
      }
    }

    return products;
  } catch (error) {
    console.error('CarrefourConnector search error', {
      message: error.message,
      zone,
      page: pageNumber
    });
    throw new Error('CARREFOUR_UNAVAILABLE');
  }
}

module.exports = {
  search,
  normalize: normalizeCarrefourProduct
};

