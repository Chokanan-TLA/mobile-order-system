// Menu pictures uploaded in the back office. They are kept in the database, so
// the shop needs no extra storage service. The browser shrinks them first.
import { createHash } from 'node:crypto';
import { httpError } from './pricing.js';

const MAX_BYTES = 1_500_000;
const URL_START = '/api/images/';

export const isUploaded = (url) => url.startsWith(URL_START);

// Saves a picture sent as a data: URL and returns the address it is served at.
export async function saveImage(db, dataUrl) {
  const [, mime, base64] = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(dataUrl)) ?? [];
  if (!mime) throw httpError(400, 'ไฟล์รูปไม่ถูกต้อง ใช้ได้เฉพาะรูป JPG, PNG หรือ WebP');
  const data = Buffer.from(base64, 'base64');
  if (data.length > MAX_BYTES) throw httpError(400, 'รูปใหญ่เกินไป');
  const imageId = createHash('sha256').update(data).digest('hex').slice(0, 32);
  // The same picture again: renew its age, so the clean-up below leaves it.
  await db.query(
    'INSERT INTO images (id, mime, data) VALUES ($1,$2,$3) ON CONFLICT (id) DO UPDATE SET created_at = now()',
    [imageId, mime, data],
  );
  return URL_START + imageId;
}

export async function imageById(db, imageId) {
  const { rows } = await db.query('SELECT mime, data FROM images WHERE id = $1', [imageId]);
  if (!rows[0]) throw httpError(404, 'ไม่พบรูปนี้');
  return { mime: rows[0].mime, data: Buffer.from(rows[0].data) };
}

// Deletes pictures no menu item uses any more. Recent ones stay for now: the
// item they belong to may still be on its way into the database.
export const deleteUnusedImages = (db) =>
  db.query(
    `DELETE FROM images i WHERE i.created_at < now() - INTERVAL '1 hour'
       AND NOT EXISTS (SELECT 1 FROM menu_items m WHERE m.image_url = '${URL_START}' || i.id)`,
  );
