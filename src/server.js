import express from 'express';
import dotenv from 'dotenv';
import { syncInventory } from './index.js';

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
        <p>Use <code>POST /sync</code> to trigger an inventory sync.</p>
        <p>Use <code>GET /health</code> for a health check.</p>
      </body>
    </html>
  `);
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.post('/sync', async (req, res) => {
  try {
    await syncInventory();
    res.json({ success: true, message: 'Inventory sync completed successfully.' });
  } catch (error) {
    console.error('Sync API error:', error);
    res.status(500).json({ success: false, error: error.message || String(error) });
  }
});

app.listen(port, () => {
  console.log(`Dev server running at http://localhost:${port}`);
  console.log('POST /sync to trigger inventory synchronization.');
});
