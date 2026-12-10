// Location corrections from visitors: drag a point to where the event actually is.
// Corrections are stored separately from the original post, applied on top of it, and can be hidden in the database.
import { db, dbReady } from '../lib/db.js';
import { inLebanon, clean, ipHash, recentCount } from '../lib/guard.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!dbReady()) return res.status(500).json({ error: 'Database not configured' });
  try {
    const b = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    if (b.website) return res.status(200).json({ ok: true });
    const lat = Number(b.lat), lon = Number(b.lon);
    if (!inLebanon(lat, lon)) return res.status(400).json({ error: 'The corrected location must be in Lebanon.' });
    const postIds = Array.isArray(b.post_ids) ? b.post_ids.map((x) => clean(x, 80)).filter((x) => /^[a-z0-9]+:[A-Za-z0-9_-]+$/.test(x)).slice(0, 40) : [];
    const reportId = /^[0-9a-f-]{36}$/.test(String(b.report_id || '')) ? b.report_id : null;
    if (!postIds.length && !reportId) return res.status(400).json({ error: 'Nothing to correct.' });
    if (postIds.length) {
      const { data } = await db('lebmap_posts?select=id&id=in.(' + postIds.map((x) => '"' + x + '"').join(',') + ')');
      if (!data || !data.length) return res.status(400).json({ error: 'Unknown incident.' });
    } else {
      const { data } = await db('lebmap_reports?select=id&id=eq.' + reportId);
      if (!data || !data.length) return res.status(400).json({ error: 'Unknown report.' });
    }
    const hash = ipHash(req);
    if ((await recentCount('lebmap_corrections', hash)) >= 20) return res.status(429).json({ error: 'Too many corrections from this connection. Try again in an hour.' });
    const row = { post_ids: postIds.length ? postIds : null, report_id: reportId, lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5,
      place: clean(b.place, 120) || null, note: clean(b.note, 500) || null, ip_hash: hash };
    const { data } = await db('lebmap_corrections?select=id,created_at,post_ids,report_id,lat,lon,place,note', { method: 'POST', body: row, prefer: 'return=representation' });
    res.status(201).json({ ok: true, correction: data[0] });
  } catch (e) {
    res.status(500).json({ error: 'Could not save the correction.' });
  }
}
