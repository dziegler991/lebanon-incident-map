// Machine translation of post text, for readers who don't read Arabic (or French/English).
// Uses Google Translate's public web endpoint, falling back to MyMemory. Results are cached in memory.
const cache = new Map();
const LANGS = new Set(['en', 'fr', 'ar']);
async function google(text, to) {
  const r = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=' + to + '&dt=t&q=' + encodeURIComponent(text));
  if (!r.ok) throw new Error('google ' + r.status);
  const j = await r.json();
  return { text: j[0].map((x) => x[0]).join(''), from: j[2] || null, engine: 'Google Translate' };
}
async function mymemory(text, to) {
  const from = /[\u0600-\u06FF]/.test(text) ? 'ar' : /[àâçéèêëîïôûùüÿœ]/i.test(text) ? 'fr' : 'en';
  if (from === to) return { text, from, engine: 'none' };
  const parts = []; // MyMemory accepts ~500 characters per request
  for (let i = 0; i < text.length; i += 480) parts.push(text.slice(i, i + 480));
  const out = [];
  for (const p of parts) {
    const r = await fetch('https://api.mymemory.translated.net/get?q=' + encodeURIComponent(p) + '&langpair=' + from + '|' + to);
    const j = await r.json();
    if (!r.ok || j.responseStatus !== 200) throw new Error('mymemory ' + (j.responseDetails || r.status));
    out.push(j.responseData.translatedText);
  }
  return { text: out.join(' '), from, engine: 'MyMemory' };
}
export default async function handler(req, res) {
  try {
    const b = req.method === 'POST' ? (typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {}) : req.query;
    const text = String(b.text || '').slice(0, 1800).trim();
    const to = LANGS.has(b.to) ? b.to : 'en';
    if (!text) return res.status(400).json({ error: 'No text' });
    const key = to + '|' + text;
    if (cache.has(key)) return res.status(200).json(cache.get(key));
    let out;
    try { out = await google(text, to); } catch (e) { out = await mymemory(text, to); }
    if (cache.size > 2000) cache.clear();
    cache.set(key, out);
    res.status(200).json(out);
  } catch (e) {
    res.status(502).json({ error: 'Translation service unavailable' });
  }
}
