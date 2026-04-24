import process from 'process';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const SHOPIFY_API_VERSION = process.env.SHOPIFY_API_VERSION || '2024-10';
const SHOPIFY_STORE = process.env.SHOPIFY_STORE;
const SHOPIFY_API_TOKEN = process.env.SHOPIFY_API_TOKEN;
const INVENTORY_URL = process.env.INVENTORY_URL;
const SHOPIFY_LOCATION_ID = process.env.SHOPIFY_LOCATION_ID;

const __filename = fileURLToPath(import.meta.url);
const isCli = process.argv[1] === __filename;

if (isCli && (!SHOPIFY_STORE || !SHOPIFY_API_TOKEN || !INVENTORY_URL)) {
  console.error('Missing required environment variables.');
  console.error('Set SHOPIFY_STORE, SHOPIFY_API_TOKEN, and INVENTORY_URL.');
  process.exit(1);
}

const shopifyBase = `https://${SHOPIFY_STORE}/admin/api/${SHOPIFY_API_VERSION}`;

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
  }
  return response.json();
}

async function fetchInventoryFeed() {
  const json = await fetchJson(INVENTORY_URL);
  if (!Array.isArray(json)) {
    throw new Error('Inventory file must be a JSON array of objects with sku and quantity.');
  }
  return json.map((item, index) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`Inventory item at index ${index} is not an object.`);
    }
    const sku = String(item.sku ?? '').trim();
    const quantity = Number(item.quantity ?? item.qnty ?? item.qty ?? item.inventory ?? NaN);
    if (!sku) {
      throw new Error(`Missing sku for inventory item at index ${index}.`);
    }
    if (!Number.isFinite(quantity)) {
      throw new Error(`Invalid quantity for SKU ${sku} at index ${index}.`);
    }
    return { sku, quantity: Math.round(quantity) };
  });
}

async function fetchLocations() {
  const url = `${shopifyBase}/locations.json`;
  const response = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': SHOPIFY_API_TOKEN,
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to load locations: ${response.status} ${response.statusText}`);
  }

  const data = await response.json();
  return data.locations || [];
}

async function findLocationId() {
  if (SHOPIFY_LOCATION_ID) {
    return SHOPIFY_LOCATION_ID;
  }
  const locations = await fetchLocations();
  const active = locations.find((location) => location.active);
  if (active) {
    return active.id;
  }
  if (locations.length > 0) {
    return locations[0].id;
  }
  throw new Error('No Shopify location available. Set SHOPIFY_LOCATION_ID or ensure the store has at least one active location.');
}

async function lookupVariantBySku(sku) {
  const query = `sku:${sku}`;
  const url = `${shopifyBase}/graphql.json`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': SHOPIFY_API_TOKEN,
    },
    body: JSON.stringify({
      query: `query productVariantBySku($query: String!) {\n  productVariants(first: 1, query: $query) {\n    edges {\n      node {\n        id\n        sku\n        inventoryItem { id }\n      }\n    }\n  }\n}\n`,
      variables: { query },
    }),
  });

  if (!response.ok) {
    throw new Error(`Shopify GraphQL lookup failed for SKU ${sku}: ${response.status} ${response.statusText}`);
  }

  const payload = await response.json();
  if (payload.errors?.length) {
    throw new Error(`GraphQL error for SKU ${sku}: ${JSON.stringify(payload.errors)}`);
  }

  const edge = payload.data?.productVariants?.edges?.[0];
  if (!edge || !edge.node) {
    return null;
  }
  return {
    sku: edge.node.sku,
    inventoryItemId: edge.node.inventoryItem?.id,
  };
}

async function setInventoryLevel(locationId, inventoryItemId, available) {
  const url = `${shopifyBase}/inventory_levels/set.json`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': SHOPIFY_API_TOKEN,
    },
    body: JSON.stringify({
      location_id: locationId,
      inventory_item_id: inventoryItemId,
      available,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Failed to set inventory for item ${inventoryItemId}: ${response.status} ${response.statusText} - ${body}`);
  }
  return response.json();
}

async function fetchShopifyGraphQL(query, variables = {}) {
  const url = `${shopifyBase}/graphql.json`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': SHOPIFY_API_TOKEN,
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!response.ok) {
    throw new Error(`Shopify GraphQL request failed: ${response.status} ${response.statusText}`);
  }

  const payload = await response.json();
  if (payload.errors?.length) {
    throw new Error(`Shopify GraphQL errors: ${JSON.stringify(payload.errors)}`);
  }
  return payload.data;
}

async function fetchShopifyProductsWithInventory() {
  if (!SHOPIFY_STORE || !SHOPIFY_API_TOKEN) {
    throw new Error('Missing required environment variables: SHOPIFY_STORE, SHOPIFY_API_TOKEN');
  }

  const inventoryItems = [];
  let cursor = null;
  let hasNextPage = true;
  const pageSize = 100;

  while (hasNextPage) {
    const query = `query productVariants($first: Int!, $after: String) {\n  productVariants(first: $first, after: $after) {\n    pageInfo { hasNextPage }\n    edges {\n      cursor\n      node {\n        id\n        sku\n        title\n        product { title }\n        inventoryItem {\n          id\n          inventoryLevels(first: 10) {\n            edges {\n              node {\n                available\n                location { id name }\n              }\n            }\n          }\n        }\n      }\n    }\n  }\n}`;

    const data = await fetchShopifyGraphQL(query, { first: pageSize, after: cursor });
    const edges = data.productVariants?.edges || [];

    for (const edge of edges) {
      const node = edge.node;
      if (!node) continue;

      const levels = (node.inventoryItem?.inventoryLevels?.edges || []).map((levelEdge) => ({
        locationName: levelEdge?.node?.location?.name || 'Unknown location',
        available: Number(levelEdge?.node?.available ?? 0),
      }));

      inventoryItems.push({
        productTitle: String(node.product?.title ?? 'Unknown product'),
        variantTitle: String(node.title ?? 'Unknown variant'),
        sku: String(node.sku ?? ''),
        inventoryItemId: String(node.inventoryItem?.id ?? ''),
        inventoryLevels: levels,
      });
    }

    hasNextPage = Boolean(data.productVariants?.pageInfo?.hasNextPage);
    cursor = edges.length > 0 ? edges[edges.length - 1].cursor : null;
  }

  return inventoryItems;
}

export async function syncInventory() {
  if (!SHOPIFY_STORE || !SHOPIFY_API_TOKEN || !INVENTORY_URL) {
    throw new Error('Missing required environment variables: SHOPIFY_STORE, SHOPIFY_API_TOKEN, INVENTORY_URL');
  }

  console.log('Starting inventory sync...');
  const inventoryItems = await fetchInventoryFeed();
  const locationId = await findLocationId();
  console.log(`Using Shopify location ID: ${locationId}`);

  for (const item of inventoryItems) {
    console.log(`Processing SKU=${item.sku}, quantity=${item.quantity}`);
    const variant = await lookupVariantBySku(item.sku);
    if (!variant) {
      console.warn(`SKU not found in Shopify: ${item.sku}. Skipping.`);
      continue;
    }
    if (!variant.inventoryItemId) {
      console.warn(`Inventory item ID missing for SKU ${item.sku}. Skipping.`);
      continue;
    }

    await setInventoryLevel(locationId, variant.inventoryItemId, item.quantity);
    console.log(`Updated SKU=${item.sku} to quantity ${item.quantity}.`);
  }

  console.log('Inventory sync complete.');
}

export { fetchInventoryFeed, fetchShopifyProductsWithInventory };

if (isCli) {
  syncInventory().catch((error) => {
    console.error('Inventory sync failed:', error.message || error);
    process.exit(1);
  });
}
