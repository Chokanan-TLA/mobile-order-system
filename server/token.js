import { randomInt } from 'node:crypto';

// The secret in a table's QR code. Without the letters and digits that look alike.
const CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';
export const newToken = () => Array.from({ length: 10 }, () => CHARS[randomInt(CHARS.length)]).join('');
