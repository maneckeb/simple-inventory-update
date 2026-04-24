# Shopify Inventory Sync

A small Node.js app that loads a JSON inventory feed from a URL and updates Shopify inventory quantities to match.

## Requirements

- Node.js 18+
- A Shopify Admin API access token with inventory and product read/write access
- A Shopify store domain such as `example.myshopify.com`
- A JSON inventory file accessible via URL

## Inventory JSON format

The feed should be an array of objects containing at least `sku` and `quantity`:

```json
[
  { "sku": "ABC123", "quantity": 12 },
  { "sku": "XYZ456", "quantity": 4 }
]
```

## Configuration

Set the following environment variables before running. The app also auto-loads variables from a local `.env` file if present.

- `SHOPIFY_STORE` - your store domain, e.g. `example.myshopify.com`
- `SHOPIFY_API_TOKEN` - Shopify Admin API access token
- `INVENTORY_URL` - URL to the JSON inventory file
- `SHOPIFY_API_VERSION` - Optional, default is `2024-10`
- `SHOPIFY_LOCATION_ID` - Optional Shopify location ID. If omitted, the app uses the first active location.

Example:

```bash
export SHOPIFY_STORE="example.myshopify.com"
export SHOPIFY_API_TOKEN="shpat_..."
export INVENTORY_URL="https://example.com/inventory.json"
export SHOPIFY_LOCATION_ID="1234567890"

npm start
```

## Run

```bash
npm install
npm start
```

## Dev server

You can run a local dev server that exposes an API endpoint to trigger the sync:

```bash
npm install
npm run serve
```

Then use:

```bash
curl -X POST http://localhost:3000/sync
```

The server also provides a health endpoint:

```bash
curl http://localhost:3000/health
```

You can view the inventory feed directly in your browser:

```bash
http://localhost:3000/inventory
```

You can also view Shopify products and their current inventory levels:

```bash
http://localhost:3000/shopify-products
```

## Error logging

The dev server logs runtime errors to `errors.log` in the project root.
If the app fails during `POST /sync` or encounters an unhandled server error, the stack trace is appended to that file.

## Notes

- The app looks up Shopify variants by SKU and updates the matched inventory item at the target location.
- If a SKU is not found, it logs a warning and skips that SKU.
- If the app cannot determine a location, it exits with an error.
