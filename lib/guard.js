import crypto from 'node:crypto';
import { db } from './db.js';
export const inLebanon = (lat, lon) => lat > 32.95 && lat < 34.75 && lon > 34.95 && lon < 36.75;
export const clean = (s, n) => String(s || '').replace(/[\u0000-\u0008\u000B-\u001F]/g, '').trim().slice(0, n);
export function ipHash(req) {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  return crypto.createHash('sha256').update(ip + (process.env.SUPABASE_URL || '')).digest('hex').slice(0, 32);
}
// Count rows a connection created in the last hour (simple abuse limit).
export async function recentCount(table, hash) {
  const hourAgo = new Date(Date.now() - 3600e3).toISOString();
  const { range } = await db(table + '?select=id&ip_hash=eq.' + hash + '&created_at=gte.' + hourAgo, { prefer: 'count=exact', headers: { Range: '0-0' } });
  return range ? parseInt(range.split('/')[1], 10) || 0 : 0;
}
