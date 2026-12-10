import { dedupe } from '../lib/core.js';
import { SOURCES, SOURCE_MAP } from '../lib/sources.js';
import { db, dbReady } from '../lib/db.js';
import { refresh, lastRefresh } from '../lib/ingest.js';

const STALE_MS = 8 * 60 * 1000;

async function fetchAll(path) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await db(path, { headers: { Range: from + '-' + (from + 999) } });
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

export default async function handler(req, res) {
  try {
    if (!dbReady()) return res.status(500).json({ error: 'Database not configured' });
    const days = Math.min(Math.max(parseInt(req.query.days || '60', 10) || 60, 1), 730);
    let state = await lastRefresh().catch(() => null);
    if (!state || Date.now() - new Date(state.at) > STALE_MS || req.query.refresh === '1') {
      const status = await refresh().catch((e) => ({ error: String(e.message || e) }));
      state = { at: new Date().toISOString(), status };
    }
    const since = new Date(Date.now() - days * 864e5).toISOString();
    const [posts, reports] = await Promise.all([
      fetchAll('lebmap_posts?select=id,source,url,original_url,posted_at,approx_date,text,category,place,lat,lon,precision&posted_at=gte.' + since + '&order=posted_at.asc'),
      fetchAll('lebmap_reports?select=id,created_at,event_at,category,status,title,description,place,lat,lon,source_url&hidden=eq.false&event_at=gte.' + since + '&order=event_at.asc'),
    ]);
    const incidents = dedupe(posts, SOURCE_MAP);
    res.setHeader('Cache-Control', 'public, s-maxage=240, stale-while-revalidate=600');
    res.status(200).json({
      generated_at: new Date().toISOString(),
      last_refresh: state,
      days,
      sources: SOURCES.map(({ id, name, kind, requested, home, via, url }) => ({ id, name, kind, requested: !!requested, home, via, url: url || null })),
      post_count: posts.length,
      incidents,
      reports,
    });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
}
