// Minimal Supabase REST client (no SDK needed). Server-side only: uses the project's secret key.
const URL_ = () => process.env.SUPABASE_URL;
const KEY = () => process.env.SUPABASE_SECRET_KEY;
export const dbReady = () => Boolean(URL_() && KEY());
export async function db(path, { method = 'GET', body, prefer, headers = {} } = {}) {
  const r = await fetch(URL_() + '/rest/v1/' + path, {
    method,
    headers: { apikey: KEY(), Authorization: 'Bearer ' + KEY(), 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error('db ' + method + ' ' + path.split('?')[0] + ' ' + r.status + ' ' + (await r.text()).slice(0, 200));
  const t = await r.text();
  return { data: t ? JSON.parse(t) : null, range: r.headers.get('content-range') };
}
export async function upsertPosts(rows) {
  if (!rows.length) return 0;
  for (let i = 0; i < rows.length; i += 500) {
    await db('lebmap_posts?on_conflict=id', { method: 'POST', body: rows.slice(i, i + 500), prefer: 'resolution=ignore-duplicates,return=minimal' });
  }
  return rows.length;
}
export function toRow(p) {
  return { id: p.id, source: p.source, url: p.url, original_url: p.original_url || null, posted_at: p.posted_at, approx_date: !!p.approx_date,
    text: p.text.slice(0, 4000), category: p.category, place: p.place, lat: p.lat, lon: p.lon, precision: p.precision,
    media: p.media || [], geo_match: p.geo_match || null, geo_method: p.geo_method || null };
}
