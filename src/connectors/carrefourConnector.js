const axios = require('axios');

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
  // Implémentation en s’appuyant sur Firecrawl, comme dans ton ancien projet.
  // On laisse Firecrawl gérer le scraping et on ne parle plus directement
  // au site Carrefour depuis ce serveur (ce qui contourne tes problèmes réseau DNS/HTTP2).

  const apiKey = process.env.FIRECRAWL_API_KEY;
  if (!apiKey) {
    console.error('FIRECRAWL_API_KEY manquant pour CarrefourConnector');
    throw new Error('CARREFOUR_UNAVAILABLE');
  }

  const cleanKeyword = (keyword || '').trim().toLowerCase();
  const pageNumber = Number(page) || 1;

  try {
    const searchUrl =
      process.env.CARREFOUR_SEARCH_URL ||
      // Même URL que dans ton ancien projet Supabase/Firecrawl:
      // https://www.carrefouruae.com/mafuae/en/search?keyword=<k>
      `https://www.carrefouruae.com/mafuae/en/search?keyword=${encodeURIComponent(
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
          Authorization: `Bearer ${apiKey}`,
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

    const products = rawProducts
      .filter((p) => p && typeof p.name === 'string' && p.price > 0)
      .map((p, index) =>
        normalizeCarrefourProduct({
          id: `carrefour-${Date.now()}-${pageNumber}-${index}`,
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

    return products;
  } catch (error) {
    console.error('CarrefourConnector search error (Firecrawl)', {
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

