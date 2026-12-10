// Import a WhatsApp chat export (the .txt from "Export chat" > "Without media") into the map.
// WhatsApp channels and community groups have no public web feed, so this is how 961 News or any
// other WhatsApp source gets in. Each message is classified and geocoded like the live sources.
//
// Usage: SUPABASE_URL=... SUPABASE_SECRET_KEY=... node scripts/import-whatsapp.mjs <export.txt> <source-id> [link]
//   source-id: 961 | mtv | daleel | any short id (unknown ids show up under their id)
//   link: optional URL stored as the post link (e.g. the channel's whatsapp.com/channel/... address)
import fs from 'node:fs';
import { analyse, hashId, normAr, ready } from '../lib/core.js';
await ready();
import { SOURCE_MAP } from '../lib/sources.js';
import { upsertPosts, toRow } from '../lib/db.js';

const [file, source, link] = process.argv.slice(2);
if (!file || !source) { console.error('usage: node scripts/import-whatsapp.mjs <export.txt> <source-id> [link]'); process.exit(1); }
const url = link || (SOURCE_MAP[source] && SOURCE_MAP[source].url) || null;
const tzOffsetHours = Number(process.env.EXPORT_UTC_OFFSET || 2); // Lebanon is UTC+2 (UTC+3 in summer)

// Handles "12/9/26, 3:24 PM - Name: text" and "[09/12/2026, 15:24:10] Name: text" layouts.
const LINE = /^\[?(\d{1,2})[\/.](\d{1,2})[\/.](\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?\]?\s*[-–]?\s*([^:]+?):\s([\s\S]*)$/;
const msgs = [];
for (const raw of fs.readFileSync(file, 'utf8').replace(/\u200e|\u200f/g, '').split(/\r?\n/)) {
  const m = LINE.exec(raw);
  if (m) msgs.push({ m, text: m[8] }); else if (msgs.length) msgs[msgs.length - 1].text += '\n' + raw;
}
const dayFirst = process.env.EXPORT_DAY_FIRST === '1' || msgs.some(({ m }) => +m[1] > 12);
const rows = [];
for (const { m, text } of msgs) {
  let [a, b, y, hh, mm, ap] = [+m[1], +m[2], +m[3], +m[4], +m[5], m[6]];
  const day = dayFirst ? a : b, month = dayFirst ? b : a; if (y < 100) y += 2000;
  if (ap) { ap = ap.toLowerCase(); if (ap === 'pm' && hh < 12) hh += 12; if (ap === 'am' && hh === 12) hh = 0; }
  const at = new Date(Date.UTC(y, month - 1, day, hh - tzOffsetHours, mm));
  const post = { id: source + ':wa' + hashId(normAr(text) + at.toISOString().slice(0, 13)), source, url, posted_at: at.toISOString(), text: text.trim() };
  const a2 = analyse(post); if (a2) rows.push(toRow(a2));
}
await upsertPosts(rows);
console.log('Read ' + msgs.length + ' messages; stored ' + rows.length + ' located protests/incidents.');
