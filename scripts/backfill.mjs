// Backfill history from the Telegram sources (walks back page by page).
// Usage: SUPABASE_URL=... SUPABASE_SECRET_KEY=... node scripts/backfill.mjs [days=30]
import { analyse, ready } from '../lib/core.js';
await ready();
import { SOURCES } from '../lib/sources.js';
import { upsertPosts, toRow } from '../lib/db.js';

const days = Number(process.argv[2] || 30);
const cutoff = Date.now() - days * 864e5;
for (const s of SOURCES.filter((x) => x.kind === 'telegram')) {
  let before = null, kept = 0, seen = 0;
  for (let i = 0; i < 300; i++) {
    const r = await fetch('https://t.me/s/' + s.handle + (before ? '?before=' + before : ''));
    const { parseTelegram } = await import('../lib/core.js');
    const posts = parseTelegram(await r.text(), s);
    if (!posts.length) break;
    seen += posts.length;
    const rows = posts.map(analyse).filter(Boolean).map(toRow);
    kept += rows.length; await upsertPosts(rows);
    before = Math.min(...posts.map((p) => +p.id.split(':').pop()));
    if (Math.min(...posts.map((p) => +new Date(p.posted_at))) < cutoff) break;
    await new Promise((r) => setTimeout(r, 400));
  }
  console.log(s.name + ': scanned ' + seen + ' posts, stored ' + kept);
}
