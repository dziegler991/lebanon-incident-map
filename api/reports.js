import { db, dbReady } from '../lib/db.js';
import { CATEGORIES } from '../lib/core.js';

import { inLebanon, clean, ipHash, recentCount } from '../lib/guard.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!dbReady()) return res.status(500).json({ error: 'Database not configured' });
  try {
    const b = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    if (b.website) return res.status(200).json({ ok: true }); // honeypot field, bots fill it
    const lat = Number(b.lat), lon = Number(b.lon);
    const title = clean(b.title, 140);
    const status = b.status === 'confirmed' ? 'confirmed' : 'tentative';
    const category = CATEGORIES[b.category] ? b.category : 'protest';
    const eventAt = new Date(b.event_at);
    if (!title || title.length < 4) return res.status(400).json({ error: 'Please describe what is happening.' });
    if (!inLebanon(lat, lon)) return res.status(400).json({ error: 'Pick a location in Lebanon on the map.' });
    if (isNaN(eventAt) || eventAt > Date.now() + 60 * 864e5 || eventAt < Date.now() - 365 * 864e5) return res.status(400).json({ error: 'Check the date and time.' });
    let source_url = clean(b.source_url, 500);
    if (source_url && !/^https?:\/\//i.test(source_url)) source_url = '';
    const ip_hash = ipHash(req);
    const count = await recentCount('lebmap_reports', ip_hash);
    if (count >= 6) return res.status(429).json({ error: 'Too many reports from this connection. Try again in an hour.' });
    const row = { event_at: eventAt.toISOString(), category, status, title, description: clean(b.description, 1500) || null, place: clean(b.place, 120) || null,
      lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5, source_url: source_url || null, ip_hash };
    const { data } = await db('lebmap_reports?select=id,created_at,event_at,category,status,title,description,place,lat,lon,source_url', { method: 'POST', body: row, prefer: 'return=representation' });
    res.status(201).json({ ok: true, report: data[0] });
  } catch (e) {
    res.status(500).json({ error: 'Could not save the report.' });
  }
}
