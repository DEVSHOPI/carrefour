const axios = require('axios');
const cheerio = require('cheerio');

function normalizeAlMayaProduct(raw) {
  const nowIso = new Date().toISOString();

  return {
    id: String(raw.id || raw.sku || raw.code || ''),
    store: 'almaya',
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
  // Scraping "live" du site almayaonline.com.
  // Comme pour Carrefour, la structure HTML peut varier, donc
  // ces sélecteurs sont une base qu'il faudra affiner.

  const pageNumber = Number(page) || 1;

  try {
    const baseUrl =
      process.env.ALMAYA_SEARCH_URL ||
      // Sans le sous-domaine www, qui ne résout pas toujours correctement
      'https://almayaonline.com/catalogsearch/result/';

    const response = await axios.get(baseUrl, {
      params: {
        q: keyword,
        p: pageNumber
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

    const productSelectors = [
      '.products-grid .item',
      '.products-list .item',
      '.product-item',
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
        node.find('.product-name a, .product-item-link, .product-title').first().text().trim() ||
        node.attr('data-name') ||
        '';

      const brand =
        node.find('.brand, .product-brand').first().text().trim() || undefined;

      const priceText =
        node
          .find('.price, .special-price .price, [data-price]')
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
        node.find('.label-sale, .discount, .offer').first().text().trim() ||
        undefined;

      const urlPath = node.find('a').attr('href') || node.attr('data-url') || '';
      const url = urlPath || undefined;

      const id =
        node.attr('data-product-id') ||
        node.attr('data-sku') ||
        (url && url.split('/').filter(Boolean).pop()) ||
        title;

      const normalized = normalizeAlMayaProduct({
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
    console.error('AlMayaConnector search error', {
      message: error.message,
      zone,
      page: pageNumber
    });
    throw new Error('ALMAYA_UNAVAILABLE');
  }
}

module.exports = {
  search,
  normalize: normalizeAlMayaProduct
};

