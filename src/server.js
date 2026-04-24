import express from 'express';
import dotenv from 'dotenv';
import { syncInventory, fetchInventoryFeed, fetchShopifyProductsWithInventory } from './index.js';
import { logError, errorLogFile } from './logger.js';

dotenv.config();

const app = express();
const port = Number(process.env.PORT || 3000);

app.use(express.json());

app.get('/', (req, res) => {
  res.send(`
    <html>
      <head><title>Shopify Inventory Sync</title></head>
      <body>
        <h1>Shopify Inventory Sync</h1>
        <ul>
          <li><a href="/inventory">View inventory feed</a></li>
          <li><a href="/shopify-products">View Shopify products and inventory</a></li>
          <li><a href="/health">Health check</a></li>
          <li>Use <code>POST /sync</code> to trigger an inventory sync.</li>
        </ul>
      </body>
    </html>
  `);
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/inventory', async (req, res) => {
  try {
    const inventoryItems = await fetchInventoryFeed();
    const rows = inventoryItems
      .map(
        (item) => `
          <tr>
            <td>${String(item.sku)}</td>
            <td>${Number(item.quantity)}</td>
          </tr>
        `
      )
      .join('');

    res.send(`
      <html>
        <head>
          <title>Inventory Feed</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 20px; }
            table { border-collapse: collapse; width: 100%; max-width: 800px; }
            th, td { border: 1px solid #ccc; padding: 8px 12px; text-align: left; }
            th { background: #f4f4f4; }
          </style>
        </head>
        <body>
          <h1>Inventory Feed</h1>
          <p>Source: ${String(process.env.INVENTORY_URL)}</p>
          <table>
            <thead>
              <tr><th>SKU</th><th>Quantity</th></tr>
            </thead>
            <tbody>
              ${rows}
            </tbody>
          </table>
          <p><a href="/">Back to home</a></p>
        </body>
      </html>
    `);
  } catch (error) {
    res.status(500).send(`Error loading inventory: ${error.message || String(error)}`);
  }
});

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

app.get('/shopify-products', async (req, res) => {
  try {
    const products = await fetchShopifyProductsWithInventory();
    const rows = products
      .map((product) => {
        if (product.inventoryLevels.length === 0) {
          return `
            <tr>
              <td>${escapeHtml(product.productTitle)}</td>
              <td>${escapeHtml(product.variantTitle)}</td>
              <td>${escapeHtml(product.sku)}</td>
              <td colspan="2">No inventory levels found</td>
            </tr>
          `;
        }

        return product.inventoryLevels
          .map(
            (level) => `
              <tr>
                <td>${escapeHtml(product.productTitle)}</td>
                <td>${escapeHtml(product.variantTitle)}</td>
                <td>${escapeHtml(product.sku)}</td>
                <td>${escapeHtml(level.locationName)}</td>
                <td>${Number(level.available)}</td>
              </tr>
            `
          )
          .join('');
      })
      .join('');

    res.send(`
      <html>
        <head>
          <title>Shopify Products Inventory</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 20px; }
            table { border-collapse: collapse; width: 100%; max-width: 1000px; }
            th, td { border: 1px solid #ccc; padding: 8px 12px; text-align: left; }
            th { background: #f4f4f4; }
          </style>
        </head>
        <body>
          <h1>Shopify Products and Inventory</h1>
          <p>Source: ${escapeHtml(String(process.env.SHOPIFY_STORE))}</p>
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>Variant</th>
                <th>SKU</th>
                <th>Location</th>
                <th>Available</th>
              </tr>
            </thead>
            <tbody>
              ${rows}
            </tbody>
          </table>
          <p><a href="/">Back to home</a></p>
        </body>
      </html>
    `);
  } catch (error) {
    res.status(500).send(`Error loading Shopify products: ${escapeHtml(error.message || String(error))}`);
  }
});

app.post('/sync', async (req, res) => {
  try {
    await syncInventory();
    res.json({ success: true, message: 'Inventory sync completed successfully.' });
  } catch (error) {
    await logError(error);
    console.error('Sync API error:', error);
    res.status(500).json({ success: false, error: error.message || String(error) });
  }
});

app.use((err, req, res, next) => {
  logError(err).catch((e) => console.error('Logger failure:', e));
  console.error('Unhandled server error:', err);
  res.status(500).json({ success: false, error: err.message || String(err) });
});

process.on('unhandledRejection', async (reason) => {
  await logError(reason);
  console.error('Unhandled rejection:', reason);
});

process.on('uncaughtException', async (error) => {
  await logError(error);
  console.error('Uncaught exception:', error);
  process.exit(1);
});

app.listen(port, () => {
  console.log(`Dev server running at http://localhost:${port}`);
  console.log('POST /sync to trigger inventory synchronization.');
  console.log(`Errors are logged to ${errorLogFile}`);
});
