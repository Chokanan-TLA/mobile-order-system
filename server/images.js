// Menu pictures uploaded in the back office. They are kept in the database, so
// the shop needs no extra storage service. The browser shrinks them first.
import { createHash } from 'node:crypto';
import { query } from './db.js';
import { httpError } from './pricing.js';

const MAX_BYTES = 1_500_000;
const URL_START = '/api/images/';

// `db` is the database as one shop sees it (inShop in db.js).
// Saves a picture sent as a data: URL and returns the address it is served at.
export async function saveImage(db, dataUrl) {
  const [, mime, base64] = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(dataUrl)) ?? [];
  if (!mime) throw httpError(400, 'ไฟล์รูปไม่ถูกต้อง ใช้ได้เฉพาะรูป JPG, PNG หรือ WebP');
  const data = Buffer.from(base64, 'base64');
  if (data.length > MAX_BYTES) throw httpError(400, 'รูปใหญ่เกินไป');
  // The shop is part of it: with the same picture in two shops, each has its own.
  const imageId = createHash('sha256').update(`${db.shopId}:`).update(data).digest('hex').slice(0, 32);
  // The same picture again: renew its age, so the clean-up below leaves it.
  await db.query(
    'INSERT INTO images (shop_id, id, mime, data) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO UPDATE SET created_at = now()',
    [db.shopId, imageId, mime, data],
  );
  return URL_START + imageId;
}

// Any shop's: everybody who knows the address may see the picture.
export async function imageById(imageId) {
  const { rows } = await query('SELECT mime, data FROM images WHERE id = $1', [imageId]);
  if (!rows[0]) throw httpError(404, 'ไม่พบรูปนี้');
  return { mime: rows[0].mime, data: Buffer.from(rows[0].data) };
}

// Deletes pictures no menu item uses any more. Recent ones stay for now: the
// item they belong to may still be on its way into the database.
export const deleteUnusedImages = (db) =>
  db.query(
    `DELETE FROM images i WHERE i.shop_id = $1 AND i.created_at < now() - INTERVAL '1 hour'
       AND NOT EXISTS (SELECT 1 FROM menu_items m WHERE m.shop_id = i.shop_id AND m.image_url = '${URL_START}' || i.id)`,
    [db.shopId],
  );
