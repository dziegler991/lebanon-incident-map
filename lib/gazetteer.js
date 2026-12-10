// Gazetteer of Lebanese places: the curated list plus every populated place and admin area in GeoNames
// (https://www.geonames.org, CC BY 4.0). GeoNames is downloaded on first use and kept in memory / /tmp,
// so the repo stays small and the place list stays current.
import zlib from 'node:zlib';
import fs from 'node:fs';
import CURATED from './curated-places.js';

const GEONAMES_ZIP = 'https://download.geonames.org/export/dump/LB.zip';
const CACHE = '/tmp/lebmap-gazetteer.json';
let memo = null;

function unzipEntry(buf, wanted) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('bad zip');
  let p = buf.readUInt32LE(eocd + 16);
  const n = buf.readUInt16LE(eocd + 10);
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    if (name === wanted) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + size);
      return method === 0 ? data : zlib.inflateRawSync(data);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error(wanted + ' not in zip');
}

const isAr = (s) => /[\u0600-\u06FF]/.test(s);
export function parseGeonames(txt) {
  const out = [];
  for (const line of txt.split('\n')) {
    const r = line.split('\t');
    if (r.length < 15) continue;
    const fclass = r[6], fcode = r[7];
    if (!(fclass === 'P' || fclass === 'A' || ['AIRP', 'PRT', 'SQR', 'UNIV', 'HSP', 'STDM', 'CMP'].includes(fcode))) continue;
    if (['ADM1H', 'ADM2H', 'PPLH', 'PPLQ', 'PPLW'].includes(fcode)) continue;
    const alts = r[3] ? r[3].split(',') : [];
    const n = [...new Set(alts.filter(isAr))];
    const l = [...new Set([r[1], r[2], ...alts.filter((a) => !isAr(a) && /^[\u0000-\u024F]+$/.test(a)).slice(0, 6)])].filter((s) => s.length >= 4);
    if (!n.length && !l.length) continue;
    out.push({ n, l, en: r[1], lat: +(+r[4]).toFixed(5), lon: +(+r[5]).toFixed(5), k: fclass === 'A' ? 'admin' : fcode === 'PPLX' ? 'spot' : 'town', p: +r[14] > 50000 ? 2 : 1 });
  }
  return out;
}

export function curatedOnly() {
  return CURATED.map(([ar, en, lat, lon, k]) => ({ n: [ar], en, lat, lon, k, p: 3 }));
}

export async function loadGazetteer() {
  if (memo) return memo;
  let geo = null;
  try { geo = JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch {}
  if (!geo) {
    try {
      const r = await fetch(GEONAMES_ZIP);
      if (!r.ok) throw new Error('GeoNames ' + r.status);
      geo = parseGeonames(unzipEntry(Buffer.from(await r.arrayBuffer()), 'LB.txt').toString('utf8'));
      try { fs.writeFileSync(CACHE, JSON.stringify(geo)); } catch {}
    } catch (e) {
      console.error('Gazetteer: GeoNames unavailable, using curated places only:', e.message);
      return curatedOnly(); // not memoised, so the next request retries GeoNames
    }
  }
  memo = curatedOnly().concat(geo);
  return memo;
}
