import { dedupe } from '../lib/core.js';
import { SOURCES, SOURCE_MAP } from '../lib/sources.js';
import { db, dbReady } from '../lib/db.js';
import { refresh, lastRefresh } from '../lib/ingest.js';

// Sources are pulled again whenever stored data is older than this, on any visit.
// A scheduled GitHub Action (.github/workflows/refresh.yml) also calls ?refresh=1 every few minutes.
const STALE_MS = 3 * 60 * 1000;
// Manual refreshes ("Refresh sources" button) are honoured at most this often across all visitors.
const MANUAL_MIN_MS = 30 * 1000;

async function fetchAll(path) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await db(path, { headers: { Range: from + '-' + (from + 999) } });
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

// Apply the newest visible correction for each post / report.
function applyCorrections(posts, reports, corrections) {
  const byPost = new Map(), byReport = new Map();
  for (const c of corrections) {
    for (const id of c.post_ids || []) { const l = byPost.get(id) || []; l.push(c); byPost.set(id, l); }
    if (c.report_id) { const l = byReport.get(c.report_id) || []; l.push(c); byReport.set(c.report_id, l); }
  }
  const fix = (x, list, label) => {
    if (!list) return x;
    const latest = list.reduce((a, b) => (new Date(b.created_at) > new Date(a.created_at) ? b : a));
    return { ...x, lat: latest.lat, lon: latest.lon, precision: 'corrected', place: latest.place || x.place,
      corrected: { at: latest.created_at, count: list.length, note: latest.note || null, original: { lat: x.lat, lon: x.lon, place: x[label] } } };
  };
  return [posts.map((p) => fix(p, byPost.get(p.id), 'place')), reports.map((r) => fix(r, byReport.get(r.id), 'place'))];
}

export default async function handler(req, res) {
  try {
    if (!dbReady()) return res.status(500).json({ error: 'Database not configured' });
    const days = Math.min(Math.max(parseInt(req.query.days || '60', 10) || 60, 1), 730);
    const manual = req.query.refresh === '1';
    let state = await lastRefresh().catch(() => null);
    const age = state ? Date.now() - new Date(state.at) : Infinity;
    let refreshed = false, throttled = false;
    if (age > STALE_MS || (manual && age > MANUAL_MIN_MS)) {
      const status = await refresh().catch((e) => ({ error: String(e.message || e) }));
      state = { at: new Date().toISOString(), status }; refreshed = true;
    } else if (manual) throttled = true;
    const since = new Date(Date.now() - days * 864e5).toISOString();
    let [posts, reports, corrections] = await Promise.all([
      fetchAll('lebmap_posts?select=id,source,url,original_url,posted_at,approx_date,text,category,place,lat,lon,precision,media,geo_match,geo_method&posted_at=gte.' + since + '&order=posted_at.asc'),
      fetchAll('lebmap_reports?select=id,created_at,event_at,category,status,title,description,place,lat,lon,source_url&hidden=eq.false&event_at=gte.' + since + '&order=event_at.asc'),
      fetchAll('lebmap_corrections?select=id,created_at,post_ids,report_id,lat,lon,place,note&hidden=eq.false&order=created_at.asc').catch(() => []),
    ]);
    [posts, reports] = applyCorrections(posts, reports, corrections);
    const incidents = dedupe(posts, SOURCE_MAP);
    res.setHeader('Cache-Control', manual ? 'no-store' : 'public, s-maxage=45, stale-while-revalidate=120');
    res.status(200).json({
      generated_at: new Date().toISOString(),
      last_refresh: state, refreshed, throttled,
      days,
      sources: SOURCES.map(({ id, name, kind, requested, home, via, url, handle }) => ({ id, name, kind, requested: !!requested, home, via, url: url || null, handle: handle || null })),
      post_count: posts.length,
      incidents,
      reports,
    });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
}
