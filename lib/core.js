// Core text processing: source parsing, classification, geocoding and de-duplication.
// Shared by the API (api/*.js) and the scripts in scripts/.
import { loadGazetteer } from './gazetteer.js';

// ---------- Arabic / English normalisation ----------
const AR_DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
export function normAr(s) {
  return String(s || '')
    .replace(/(?<=[\u0600-\u06FF])[\u0640.\u200c\u200d]+(?=[\u0600-\u06FF\u0640])/g, '') // "انفجــ.ــار" -> "انفجار"
    .replace(/\u0640/g, '')
    .replace(AR_DIACRITICS, '')
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
    .replace(/\u0649/g, '\u064A')
    .replace(/\u0629/g, '\u0647')
    .replace(/\u0624/g, '\u0648')
    .replace(/\u0626/g, '\u064A')
    .toLowerCase()
    .replace(/[^\u0621-\u064Aa-z0-9]+/g, ' ')
    .trim();
}
const tok = (s) => normAr(s).split(' ').filter(Boolean);

// ---------- Gazetteer index ----------
const KIND_RANK = { corrected: 9, spot: 4, town: 3, admin: 1, city: 2, area: 0 };
// Arabic names that are also common words; only accepted after a place cue ("في", "بلدة", "قضاء" ...).
const AMBIGUOUS = new Set(['صور', 'الجديده', 'الحدث', 'المناره', 'السلام', 'العين', 'الوسطي', 'الجنوب', 'الشمال', 'المطار', 'المرفا', 'الضاحيه', 'القبه', 'المتن', 'الرينغ', 'الزوق', 'البقاع', 'الشوف', 'عكار', 'كسروان', 'الصفا', 'النور', 'الفوقا', 'التحتا', 'الحمرا', 'الحمراء', 'الدوره', 'الكولا', 'المزرعه', 'الجناح', 'المصنع', 'الجيه', 'الخيام', 'المتحف', 'الصياد', 'العبده', 'الملعب البلدي']);
// Never treat these as places (frequent words that collide with village names in GeoNames).
const BLOCK = new Set(['لبنان', 'الجيش', 'الحرب', 'الدوله', 'الحكومه', 'الرئيس', 'المجلس', 'الوطنيه', 'القوات', 'الامن', 'العام', 'اليوم', 'الان', 'عاجل', 'مصدر', 'مصادر', 'الحزب', 'حزب', 'الله', 'اسرائيل', 'الاسرائيلي', 'القصر', 'البحر', 'النهر', 'الجبل', 'السهل', 'الوادي', 'العين', 'عين', 'بير', 'دير', 'كفر', 'تل', 'المدينه', 'المنطقه', 'البلده', 'السراي', 'مجلس', 'نيسان', 'ايار', 'حزيران', 'تموز', 'اب', 'ايلول', 'شباط', 'اذار', 'الشرقيه', 'الغربيه', 'الجنوبيه', 'الشماليه', 'الكبير', 'الصغير', 'الحاره', 'الضيعه', 'الساحه', 'الطريق', 'المصرف', 'البيت', 'السوق', 'المركز', 'الحي', 'الملعب', 'الكنيسه', 'الجامع', 'المسجد', 'المدرسه', 'القلعه', 'المستشفي', 'الحدود', 'الخط', 'سوريا', 'غزه', 'ايران', 'العراق', 'الاردن', 'مصر', 'تركيا', 'قطر', 'السعوديه', 'الامارات', 'اميركا', 'فرنسا', 'روسيا', 'الصين', 'المانيا', 'اوكرانيا', 'اليمن', 'دمشق', 'حلب', 'حمص', 'طهران', 'القدس', 'حيفا', 'يافا', 'عكا', 'الجليل', 'المطله', 'كريات', 'شمونه', 'نهاريا', 'رفح', 'خان', 'يونس', 'جباليا', 'الضفه', 'جنين', 'نابلس', 'طولكرم', 'الخليل', 'رام', 'الزهراء', 'الامام', 'الشهيد', 'الشهداء', 'السيد', 'الشيخ', 'المختار', 'البلديه', 'الجامعه', 'الوزير', 'النائب', 'المحافظ', 'العقيد', 'المقدم', 'الرائد', 'الملازم', 'المعهد', 'المرج', 'الصالحيه', 'الميناء', 'الرمل', 'الصحراء', 'الغابه', 'النبي', 'مار', 'سيده', 'جديده', 'معركه', 'العوده', 'الجندي', 'الوقف', 'السياحه', 'قبرص', 'الجوار', 'عمران', 'صنعاء', 'صعده', 'الشعب', 'كنيسه', 'المغاره', 'مغاره', 'الحمرا بلازا', 'الضيعه', 'العمليه', 'الجبهه', 'المقاومه', 'الشمالي', 'الجنوبي', 'الحديقه', 'المدخل', 'الوسط', 'المنزل', 'منزل', 'سياره', 'مبني', 'المبني',  'الجزيره', 'جزيره', 'معاد', 'معادي', 'المعادي', 'دوار', 'الدوار', 'مستديره', 'المستديره', 'سهل', 'وادي', 'جبل', 'محطه', 'المحطه', 'السفاره', 'العدو', 'اسرائيلي', 'الاسرائيليه', 'الضربه', 'الغاره', 'الهدف', 'المستهدف', 'الشريط', 'الحدودي', 'القرى', 'البلدات', 'الطائره', 'المسيره', 'الاحتلال', 'المعبر', 'الحاجز', 'المرفق', 'الموقع', 'التلال', 'تلال', 'المرتفعات', 'مرتفعات', 'المنصوره', 'الشرق', 'الغرب', 'حماه', 'الحسن', 'الحسين', 'علي', 'محمد', 'احمد', 'حسن', 'حسين', 'ابراهيم', 'سليمان', 'يوسف', 'فرح', 'سلام', 'نور', 'امل', 'هلا', 'الريحان', 'الزيتون', 'التفاح', 'القمر', 'الشمس', 'الوردة', 'الورده', 'العقبه', 'العريش', 'البيره', 'السعديات', 'حي', 'باب', 'ساحه', 'جسر', 'برج', 'سوق', 'مستشفي']);
const CUES = new Set(['في', 'فى', 'بلده', 'مدينه', 'قضاء', 'منطقه', 'محيط', 'اطراف', 'قرب', 'جنوب', 'شمال', 'ساحه', 'شارع', 'طريق', 'بين', 'خراج', 'حي', 'مخيم', 'على', 'علي', 'الى', 'الي', 'من', 'ب', 'مستديره', 'اوتوستراد', 'تقاطع', 'جسر']);

const EN_STOP = new Set(['beirut port', 'lebanon', 'south', 'north', 'israel', 'syria', 'army', 'state', 'hezbollah', 'minister', 'president', 'government', 'security', 'general', 'square', 'street', 'river', 'mount', 'church', 'mosque', 'school', 'hospital', 'district', 'village', 'center', 'centre', 'market', 'saint', 'major', 'march', 'alarm', 'jabal', 'tallet', 'kfar', 'deir', 'ain', 'beit', 'haret', 'nabi', 'qasr', 'marj', 'sahel', 'wadi', 'bayt', 'karm']);
let AR_INDEX = new Map(); // normalised token string -> place
let EN_INDEX = new Map();
let MAXN = 1;
let indexed = null;
// Each name maps to every place that carries it. Curated entries replace GeoNames entries of the same name.
function addCand(index, key, p) {
  const list = index.get(key) || [];
  if (p.p === 3 && list.some((x) => x.p !== 3)) list.length = 0;
  if (p.p !== 3 && list.some((x) => x.p === 3)) return;
  if (!list.some((x) => x.lat === p.lat && x.lon === p.lon)) list.push(p);
  index.set(key, list);
}
// Pick among same-named places. Names shared by villages far apart are resolved by the other places the post mentions.
function pick(cands, anchors) {
  let spread = 0;
  for (let i = 0; i < cands.length; i++) for (let j = i + 1; j < cands.length; j++) spread = Math.max(spread, km(cands[i], cands[j]));
  const byPop = [...cands].sort((a, b) => (b.p || 0) - (a.p || 0));
  if (spread < 5) return { place: byPop[0], ambiguous: null };
  if (anchors.length) {
    const d = (c) => Math.min(...anchors.map((a) => km(a, c)));
    const best = [...cands].sort((a, b) => d(a) - d(b))[0];
    return { place: best, ambiguous: 'resolved' };
  }
  return { place: byPop[0], ambiguous: 'unresolved' };
}

// Load the gazetteer and build the name indexes. Call (and await) once before analyse().
export async function ready() {
  const GAZ = await loadGazetteer();
  if (indexed === GAZ) return;
  AR_INDEX = new Map(); EN_INDEX = new Map(); MAXN = 1;
  for (const p of GAZ) {
  for (const n of p.n || []) {
    const t = tok(n);
    if (!t.length) continue;
    const key = t.join(' ');
    if (t.length === 1 && (key.length < 4 || BLOCK.has(key)) && p.p < 3) continue;
    if (BLOCK.has(key)) continue;
    addCand(AR_INDEX, key, p);
    // also index without the article for names like "الخيام" -> "خيام"? No: Arabic news keeps the article.
    MAXN = Math.max(MAXN, t.length);
  }
  for (const n of p.l || []) {
    const key = n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    if (key.length < 5 || EN_STOP.has(key)) continue;
    addCand(EN_INDEX, key, p);
  }
  }
  indexed = GAZ;
}
function variants(t) {
  const v = [t];
  if (t.length > 3 && /^[وف]/.test(t)) v.push(t.slice(1));
  for (const x of [...v]) {
    if (x.startsWith('لل') && x.length > 4) v.push('ال' + x.slice(2));
    if (x.length > 3 && /^[بلك]/.test(x)) v.push(x.slice(1));
    if (x.startsWith('وب') || x.startsWith('ول')) v.push(x.slice(2));
  }
  return [...new Set(v)];
}

// Words as written in the post, aligned with tok() where possible (used to show which words placed the point).
function rawTokens(text) {
  return String(text || '').replace(/(?<=[\u0600-\u06FF])[\u0640.\u200c\u200d]+(?=[\u0600-\u06FF\u0640])/g, '').replace(/\u0640/g, '')
    .replace(/[^\u0621-\u064A\u0660-\u0669\u0670-\u06FFA-Za-z0-9\u064B-\u065F]+/g, ' ').trim().split(/\s+/).filter(Boolean);
}
function finish(hits, t, raw) {
  if (!hits.length) return null;
  const anchors = hits.filter((h) => h.cands.length === 1 || pick(h.cands, []).ambiguous === null).map((h) => pick(h.cands, []).place);
  for (const h of hits) {
    const others = anchors.filter((a) => !h.cands.includes(a));
    const r = pick(h.cands, others);
    h.place = r.place; h.ambiguous = r.ambiguous;
  }
  hits.sort((a, b) => (KIND_RANK[b.place.k] ?? 2) - (KIND_RANK[a.place.k] ?? 2) || (b.cue - a.cue) || ((a.ambiguous === 'unresolved') - (b.ambiguous === 'unresolved')) || a.pos - b.pos);
  let h = hits[0];
  // "<spot> in <town>" (e.g. "حي الرويس في النبطية الفوقا", "جسر فؤاد شهاب في جونية"): a neighbourhood or landmark name
  // followed closely by a town far from that landmark means a same-named spot in that town, so use the town.
  const inTown = hits.find((o) => o !== h && ['town', 'city'].includes(o.place.k) && o.pos > h.pos && o.pos - (h.pos + h.len) <= 3 && km(o.place, h.place) > 10);
  if (inTown && h.place.k === 'spot') h = inTown;
  const words = (raw && raw.length === t.length ? raw : t).slice(h.pos, h.pos + h.len).join(' ');
  const method = h.place.p === 3 ? 'curated' : h.ambiguous === 'resolved' ? 'gazetteer-resolved' : h.ambiguous === 'unresolved' ? 'gazetteer-ambiguous' : 'gazetteer';
  return { name: h.place.en, lat: h.place.lat, lon: h.place.lon, precision: h.place.k, curated: h.place.p === 3 && h.cue, match: words, method };
}
export function geocodeAr(text) {
  const t = tok(text);
  const hits = [];
  for (let i = 0; i < t.length; i++) {
    const firstVars = variants(t[i]);
    for (let n = Math.min(MAXN, t.length - i); n >= 1; n--) {
      let found = null, usedPrefix = false, keyUsed = null;
      for (const fv of firstVars) {
        const key = [fv, ...t.slice(i + 1, i + n)].join(' ');
        const p = AR_INDEX.get(key);
        if (p) { found = p; usedPrefix = fv !== t[i]; keyUsed = key; break; }
      }
      if (!found) continue;
      const cue = (i > 0 && CUES.has(t[i - 1])) || (usedPrefix && /^و?ب/.test(t[i]));
      if (n === 1 && AMBIGUOUS.has(keyUsed) && !cue) break;
      hits.push({ cands: found, pos: i, len: n, cue });
      i += n - 1;
      break;
    }
  }
  return finish(hits, t, rawTokens(text));
}
export function geocodeEn(text) {
  const raw = String(text || '').replace(/[^A-Za-z0-9\u00C0-\u024F]+/g, ' ').trim().split(/\s+/);
  const w = String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ');
  const hits = [];
  for (let i = 0; i < w.length; i++) for (let n = 4; n >= 1; n--) {
    if (i + n > w.length) continue;
    const p = EN_INDEX.get(w.slice(i, i + n).join(' '));
    if (p) { hits.push({ cands: p, pos: i, len: n, cue: false }); i += n - 1; break; }
  }
  return finish(hits, w, raw);
}

// ---------- Classification ----------
export const CATEGORIES = {
  protest: 'Protest / sit-in',
  roadblock: 'Road closure',
  strike: 'Air strike / shelling',
  explosion: 'Explosion',
  clash: 'Shooting / clash',
  security: 'Security operation',
  fire: 'Fire / accident',
};
const RULES = [
  ['protest', /(اعتصام|معتصم|تظاهر|مظاهره|متظاهر|احتجاج|محتج|وقفه تضامنيه|مسيره (احتجاجيه|شعبيه|سيار)|تحرك (احتجاجي|شعبي|مطلبي)|اضراب|مسيره راجله)/, /\b(protest|sit-in|sit in|demonstrat|rally|rallies|marched|strike action|walkout)/],
  ['roadblock', /(قطع (ال)?طريق|قطع (ال)?اوتوستراد|يقطعون|قطعوا|اقفال (ال)?طريق|حرق (ال)?اطارات|اطارات مشتعله)/, /\b(road ?block|blocked (the )?(road|highway)|burning tires|burning tyres)/],
  ['strike', /(غاره|غارات|استهداف|استهدف|قصف|مسيره (اسرائيليه|معاديه)|المسيره|درون|صاروخ|قذيفه|قذائف|مدفعي|الطيران الحربي|طائره مسيره)/, /\b(air ?strike|drone strike|shelling|shelled|bombard|strike on|struck)/],
  ['explosion', /(انفجار|تفجير|عبوه|دوي)/, /\b(explosion|blast|explosive)/],
  ['clash', /(اطلاق نار|اطلاق (ال)?رصاص|اطلاق النار|اشتباك|اشكال|رصاص طائش|جريمه قتل|مقتل|اغتيال|طعن)/, /\b(gunfire|shooting|shot dead|clash|gunmen|stabb|killed in a)/],
  ['security', /(مداهمه|دهم|توقيف|اوقف|القوه الضاربه|اقتحام)/, /\b(raid|arrest|detain)/],
  ['fire', /(حريق|حرائق|حادث سير|تصادم|انقلاب سياره|سقوط مبني|انهيار مبني)/, /\b(fire broke|blaze|car accident|collision|building collapse)/],
];
const AR_RULES = RULES.map(([cat, ar, en]) => [cat, new RegExp('(?:^| )(?:[وفبلك]|ال|وال|بال|لل|فال|كال)?(?:' + ar.source.slice(1, -1) + ')'), en]);
const INTERVIEW = /^[^:\n]{0,90}(لـ|للـ|ل)\s?["“]?(LBCI|MTV|الجديد|ليبانون ديبايت|الجزيره|العربيه|الحدث)["”]?\s*:/i;
export function classify(text) {
  if (INTERVIEW.test(String(text || ''))) return null;
  const a = normAr(text);
  const e = String(text || '').toLowerCase();
  for (const [cat, ar, en] of AR_RULES) if (ar.test(a) || en.test(e)) return cat;
  return null;
}

// ---------- Build a normalised post ----------
const FOREIGN = /(سوريا|السوري|السوريه|دمشق|درعا|حمص|حلب|ادلب|غزه|القطاع|الضفه|ايران|الايراني|طهران|العراق|بغداد|اليمن|الحوثي|افغانستان|باكستان|اوكرانيا|روسيا|موسكو|كييف|السودان|ليبيا|تركيا|الاردن|مصر|القاهره|واشنطن|اسرائيل|تل ابيب|حيفا|الجولان|فرنسا|باريس|المانيا|بريطانيا|لندن|الصين|الهند|فنزويلا|المكسيك|كاليفورنيا|نيويورك|الولايات المتحده)/;
const FOREIGN_EN = /\b(syria|gaza|iran|iraq|yemen|ukraine|russia|israel|tel aviv|sudan|venezuela|mexico|turkey|jordan|egypt|afghanistan)\b/i;
export function cleanText(t) {
  return String(t || '').replace(/\s*https?:\/\/(x|twitter)\.com\/\S+\s+\w+ \d{1,2}, \d{4} at \d{1,2}:\d{2}[AP]M\s*$/, '').replace(/https?:\/\/\S+/g, '').replace(/#\w+/g, '').trim();
}
export function originalLink(t) { const m = /https?:\/\/(?:x|twitter)\.com\/[A-Za-z0-9_]+\/status\/\d+/.exec(String(t || '')); return m ? m[0] : null; }
// Some channels post digests of several unrelated headlines in one message. Treat each headline separately
// and keep the first one that is both an incident and names a place, so a place from one headline is never
// attached to an event from another.
function segments(text) { return String(text || '').split(/\n+|\s{3,}/).map((x) => x.replace(/^[*•\-–\s]+|[*\s]+$/g, '').trim()).filter((x) => x.length > 15); }
export function analyse(post) {
  const segs = segments(post.text);
  if (segs.length >= 3) {
    for (const seg of segs) {
      const r = analyseOne({ ...post, text: seg });
      if (r) return { ...r, digest: true };
    }
    return null;
  }
  return analyseOne(post);
}
function analyseOne(post) {
  const category = classify(post.text);
  if (!category) return null;
  const isAr = /[\u0600-\u06FF]/.test(post.text);
  const loc = (isAr ? geocodeAr(post.text) : null) || geocodeEn(post.text) || (isAr ? null : null);
  if (!loc) return null;
  const foreign = isAr ? FOREIGN.test(normAr(post.text).replace(/اسرائيلي?ه?/g, (m) => m)) : FOREIGN_EN.test(post.text);
  // Lebanese outlets report a lot of foreign news; drop it unless a curated Lebanese place is named with a clear cue.
  if (foreign && loc.curated !== true) return null;
  return { ...post, original_url: post.original_url || originalLink(post.text), text: cleanText(post.text), category, place: loc.name, lat: loc.lat, lon: loc.lon, precision: loc.precision, geo_match: loc.match, geo_method: loc.method };
}

// ---------- Source parsers ----------
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; LebanonIncidentMap/1.0; +https://github.com/dziegler991/lebanon-incident-map)' };
const decode = (s) => s.replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));

// Photos and videos attached to a Telegram post (public preview). Telegram's CDN links can expire;
// the app also offers Telegram's own embed of the post, which always shows current media.
export function parseMedia(blk) {
  const media = [];
  const bg = (s) => { const m = /background-image:url\('([^']+)'\)/.exec(s); return m ? m[1] : null; };
  for (const m of blk.matchAll(/<a class="tgme_widget_message_photo_wrap[^"]*"[^>]*style="([^"]*)"/g)) { const u = bg(m[1]); if (u) media.push({ type: 'photo', url: u }); }
  for (const m of blk.matchAll(/<a class="tgme_widget_message_video_player[^"]*"[\s\S]*?<\/a>/g)) {
    const thumb = /tgme_widget_message_video_thumb"[^>]*style="([^"]*)"/.exec(m[0]);
    const src = /<video[^>]*src="([^"]+)"/.exec(m[0]);
    media.push({ type: 'video', url: src ? src[1] : null, thumb: thumb ? bg(thumb[1]) : null });
  }
  return media.slice(0, 6);
}
export function parseTelegram(html, source) {
  const out = [];
  for (const blk of html.split('<div class="tgme_widget_message_wrap').slice(1)) {
    const id = /data-post="([^"]+)"/.exec(blk);
    const dt = /<time datetime="([^"]+)"/.exec(blk);
    const tx = /<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(blk);
    if (!id || !dt || !tx) continue;
    const text = decode(tx[1]).trim();
    if (!text) continue;
    out.push({ id: source.id + ':' + id[1].split('/')[1], source: source.id, url: 'https://t.me/' + id[1], posted_at: new Date(dt[1]).toISOString(), text, media: parseMedia(blk) });
  }
  return out;
}
export async function fetchTelegram(source, pages = 2) {
  let before = null; const all = [];
  for (let i = 0; i < pages; i++) {
    const r = await fetch('https://t.me/s/' + source.handle + (before ? '?before=' + before : ''), { headers: UA });
    if (!r.ok) break;
    const posts = parseTelegram(await r.text(), source);
    if (!posts.length) break;
    all.push(...posts);
    before = Math.min(...posts.map((p) => +p.id.split(':').pop()));
  }
  return all;
}

function beirutDateParts(d) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Beirut', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const o = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return o;
}
function beirutToUtc(y, m, d, hh, mm) {
  // find the UTC instant whose Beirut wall-clock equals the given time
  let guess = Date.UTC(y, m - 1, d, hh, mm) - 2 * 3600e3;
  for (let k = 0; k < 2; k++) {
    const p = beirutDateParts(new Date(guess));
    const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    guess += Date.UTC(y, m - 1, d, hh, mm) - wall;
  }
  return new Date(guess);
}
export function hashId(s) { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

// Daleel Beiruty mirrors its WhatsApp channel on its homepage ("قناة دليل بيروتي – تحديثات فورية على واتساب").
// Items only carry a wall-clock time, so the date is inferred (latest occurrence of that time, Beirut time).
export function parseDaleel(html, source, now = new Date()) {
  const out = [];
  const i = html.indexOf('\u0642\u0646\u0627\u0629 \u062f\u0644\u064a\u0644 \u0628\u064a\u0631\u0648\u062a\u064a');
  const seg = i >= 0 ? html.slice(i) : html;
  const re = /<article[\s\S]*?<time[^>]*>(\d{1,2}):(\d{2})<\/time>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>[\s\S]*?<\/article>/g;
  let m; const p = beirutDateParts(now);
  while ((m = re.exec(seg))) {
    let at = beirutToUtc(+p.year, +p.month, +p.day, +m[1], +m[2]);
    if (at - now > 10 * 60e3) at = new Date(at - 864e5);
    for (const part of decode(m[3]).split(/\n\s*\n/)) {
      const text = part.trim(); if (text.length < 12) continue;
      out.push({ id: source.id + ':' + hashId(normAr(text)), source: source.id, url: source.url, posted_at: at.toISOString(), text, approx_date: true });
    }
  }
  return out;
}
export async function fetchDaleel(source) {
  const r = await fetch('https://daleelbeiruty.com/', { headers: UA });
  if (!r.ok) throw new Error('daleel ' + r.status);
  return parseDaleel(await r.text(), source);
}

export async function fetchRss(source) {
  const r = await fetch(source.feed, { headers: UA });
  if (!r.ok) throw new Error(source.id + ' ' + r.status);
  const x = await r.text(); const out = [];
  for (const it of x.split('<item>').slice(1)) {
    const g = (t) => { const m = new RegExp('<' + t + '[^>]*>([\\s\\S]*?)</' + t + '>').exec(it); return m ? decode(m[1].replace(/<!\[CDATA\[|\]\]>/g, '')).trim() : ''; };
    const link = g('link'); const date = g('pubDate');
    if (!link || !date) continue;
    out.push({ id: source.id + ':' + hashId(link), source: source.id, url: link, posted_at: new Date(date).toISOString(), text: (g('title') + '\n' + g('description')).trim() });
  }
  return out;
}

// ---------- De-duplication ----------
const STOP = new Set(['في', 'من', 'على', 'علي', 'الى', 'الي', 'عن', 'ان', 'او', 'مع', 'بعد', 'قبل', 'هذا', 'هذه', 'التي', 'الذي', 'و', 'عاجل', 'the', 'a', 'of', 'in', 'on', 'to', 'and']);
function bag(text) { return new Set(tok(text).filter((w) => w.length > 2 && !STOP.has(w))); }
function jaccard(a, b) { let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i || 1); }
function km(a, b) { const R = 6371, r = Math.PI / 180; const dl = (b.lat - a.lat) * r, dn = (b.lon - a.lon) * r; const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }

// Posts describing the same event (same type, within ~3 km, close in time and similar wording) are merged into one incident.
export function dedupe(posts, sourcesMeta = {}) {
  const sorted = [...posts].sort((a, b) => new Date(a.posted_at) - new Date(b.posted_at));
  const clusters = [];
  for (const p of sorted) {
    const t = +new Date(p.posted_at); const b = bag(p.text);
    let best = null, bestScore = 0;
    for (let k = clusters.length - 1; k >= 0; k--) {
      const c = clusters[k];
      if (t - c.last > 12 * 3600e3) { if (t - c.first > 24 * 3600e3) continue; }
      if (c.category !== p.category && !(c.category === 'roadblock' && p.category === 'protest') && !(c.category === 'protest' && p.category === 'roadblock')) continue;
      if (km(c, p) > 3) continue;
      const sim = Math.max(...c.bags.map((x) => jaccard(x, b)));
      const dt = Math.abs(t - c.last) / 3600e3;
      const score = sim + (dt < 1.5 ? 0.25 : dt < 6 ? 0.1 : 0) + (c.place === p.place ? 0.1 : 0);
      if (sim >= 0.6 || score >= 0.45) if (score > bestScore) { best = c; bestScore = score; }
    }
    const ref = { id: p.id, source: p.source, source_name: (sourcesMeta[p.source] || {}).name || p.source, url: p.url, original_url: p.original_url || null, posted_at: p.posted_at, text: p.text, approx_date: !!p.approx_date,
      media: p.media || [], place: p.place, geo_match: p.geo_match || null, geo_method: p.geo_method || null, precision: p.precision, corrected: p.corrected || null };
    if (best) {
      if (!best.items.some((x) => x.id === p.id)) best.items.push(ref);
      best.bags.push(b); best.last = Math.max(best.last, t);
      if (KIND_RANK[p.precision] > KIND_RANK[best.precision]) Object.assign(best, { place: p.place, lat: p.lat, lon: p.lon, precision: p.precision, geo: p });
    } else {
      clusters.push({ category: p.category, place: p.place, lat: p.lat, lon: p.lon, precision: p.precision, geo: p, first: t, last: t, bags: [b], items: [ref] });
    }
  }
  const out = clusters.map((c) => ({
    id: hashId(c.items[0].id), kind: 'news', category: c.category, place: c.place, lat: c.lat, lon: c.lon, precision: c.precision,
    geo_match: c.geo.geo_match || null, geo_method: c.precision === 'corrected' ? 'corrected' : c.geo.geo_method || null, geo_source: c.geo.id,
    corrected: c.geo.corrected || null,
    date: new Date(c.first).toISOString(), last: new Date(c.last).toISOString(),
    sources: c.items, source_count: new Set(c.items.map((x) => x.source)).size, possible_duplicates: [],
  }));
  // Possible duplicates: incidents that were NOT merged but look like the same event
  // (compatible type, within 6 km, within 8 hours, and either a different outlet or partly similar wording).
  const compat = (a, b) => a === b || (['protest', 'roadblock'].includes(a) && ['protest', 'roadblock'].includes(b)) || (['strike', 'explosion'].includes(a) && ['strike', 'explosion'].includes(b));
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      const a = out[i], b = out[j];
      const dt = Math.abs(new Date(b.date) - new Date(a.date)) / 3600e3;
      if (dt > 8) continue;
      if (!compat(a.category, b.category)) continue;
      const d = km(a, b); if (d > 6) continue;
      const sa = new Set(a.sources.map((x) => x.source)); const otherOutlet = b.sources.some((x) => !sa.has(x.source));
      const sim = Math.max(...clusters[i].bags.flatMap((x) => clusters[j].bags.map((y) => jaccard(x, y))));
      if (!otherOutlet && sim < 0.3) continue;
      const score = Math.round((sim * 0.5 + (1 - d / 6) * 0.3 + (1 - dt / 8) * 0.2) * 100) / 100;
      if (score < 0.35) continue;
      const why = (a.place === b.place ? 'same place' : d.toFixed(1) + ' km apart') + ', ' + (dt < 1 ? Math.round(dt * 60) + ' min' : dt.toFixed(1) + ' h') + ' apart' + (sim >= 0.3 ? ', similar wording' : '') + (otherOutlet ? ', different outlets' : '');
      a.possible_duplicates.push({ id: b.id, score, why }); b.possible_duplicates.push({ id: a.id, score, why });
    }
  }
  for (const x of out) x.possible_duplicates = x.possible_duplicates.sort((p, q) => q.score - p.score).slice(0, 4);
  return out;
}
