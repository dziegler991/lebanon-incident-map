import { analyse, fetchTelegram, fetchDaleel, ready } from './core.js';
import { SOURCES } from './sources.js';
import { db, upsertPosts, toRow } from './db.js';

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

// Pull the newest posts from every live source, keep the ones that describe a located protest or incident, store them.
export async function refresh({ pages = 2 } = {}) {
  await ready();
  const status = {};
  const results = await Promise.allSettled(SOURCES.map(async (s) => {
    let raw = [];
    if (s.kind === 'telegram') raw = await withTimeout(fetchTelegram(s, pages), 15000);
    else if (s.kind === 'daleel') raw = await withTimeout(fetchDaleel(s), 15000);
    else { status[s.id] = { ok: true, fetched: 0, note: 'import only' }; return []; }
    const kept = raw.map(analyse).filter(Boolean);
    status[s.id] = { ok: true, fetched: raw.length, kept: kept.length };
    return kept;
  }));
  results.forEach((r, i) => { if (r.status === 'rejected') status[SOURCES[i].id] = { ok: false, error: String(r.reason && r.reason.message || r.reason) }; });
  const rows = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])).map(toRow);
  await upsertPosts(rows);
  await db('lebmap_state?on_conflict=key', { method: 'POST', body: [{ key: 'last_refresh', value: { at: new Date().toISOString(), status }, updated_at: new Date().toISOString() }], prefer: 'resolution=merge-duplicates,return=minimal' });
  return status;
}

export async function lastRefresh() {
  const { data } = await db('lebmap_state?key=eq.last_refresh&select=value');
  return data && data[0] ? data[0].value : null;
}
