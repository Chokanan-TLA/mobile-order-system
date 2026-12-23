// The built site and its API on one port, like production, with an empty
// in-memory database (sample menu and tables only).
import path from 'node:path';
import express from 'express';

process.env.PGLITE_DIR = 'memory';
process.env.ADMIN_PIN = '1234';
const { default: api } = await import('../server/app.js');

const dist = path.resolve(import.meta.dirname, '../dist');
const site = express();
site.use(express.static(dist));
site.use((req, res, next) => (req.path.startsWith('/api/') ? api(req, res, next) : res.sendFile(path.join(dist, 'index.html'))));
site.listen(4174, () => console.log('http://localhost:4174'));
