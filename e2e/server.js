// The built site and its API on one port, like production, with an empty
// in-memory database (sample menu and tables only). The ids of orders and bills
// start far away from the numbers that people see, so a test notices when a
// page shows the wrong one.
import path from 'node:path';
import express from 'express';

export async function startSite() {
  process.env.PGLITE_DIR = 'memory';
  const { default: api } = await import('../server/app.js');
  const { query } = await import('../server/db.js');
  const accounts = await import('../server/testAccounts.js');
  await query(`SELECT setval('orders_id_seq', 5000), setval('bills_id_seq', 7000)`);

  const dist = path.resolve(import.meta.dirname, '../dist');
  const site = express();
  site.use(express.static(dist));
  site.use((req, res, next) => (req.path.startsWith('/api/') ? api(req, res, next) : res.sendFile(path.join(dist, 'index.html'))));
  const server = site.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  return { url: `http://localhost:${server.address().port}`, query, ...accounts, close: () => server.closeAllConnections() ?? server.close() };
}
