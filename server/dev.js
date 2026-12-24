import { randomBytes } from 'node:crypto';

// For making the owner's account on /setup. On a server it is set by whoever runs it.
process.env.OWNER_SETUP_CODE ||= randomBytes(9).toString('base64url');
const { default: app } = await import('./app.js');

const port = Number(process.env.PORT) || 3001;
app.listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
  console.log(`Setup code for the owner's account (page /setup, only while the shop has no owner): ${process.env.OWNER_SETUP_CODE}`);
});
