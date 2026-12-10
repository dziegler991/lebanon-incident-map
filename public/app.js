/* Lebanon Incident Map — front end. No build step; plain browser JavaScript. MIT licence. */
(function () {
  'use strict';

  var CATS = {
    protest: { label: 'Protest / sit-in', color: '#8c2f24' },
    roadblock: { label: 'Road closure', color: '#b8621b' },
    strike: { label: 'Air strike / shelling', color: '#2b2b2b' },
    explosion: { label: 'Explosion', color: '#a07f17' },
    clash: { label: 'Shooting / clash', color: '#4a5d75' },
    security: { label: 'Security operation', color: '#5d7457' },
    fire: { label: 'Fire / accident', color: '#8f877d' }
  };
  var TZ = 'Asia/Beirut';
  var state = {
    data: null, from: null, to: null, cats: new Set(Object.keys(CATS)), sources: new Set(),
    multiOnly: false, showConfirmed: true, showTentative: true, q: '', loadedDays: 0
  };
  var $ = function (id) { return document.getElementById(id); };
  var tidy = function (s) { return String(s || '').replace(/https?:\/\/\S+/g, '').replace(/\s{2,}/g, ' ').trim(); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); };

  // ---------- time helpers (always shown in Beirut time) ----------
  var fmtFull = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  var fmtShort = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  var fmtDay = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  var dayKey = function (d) { return fmtDay.format(new Date(d)); };
  function beirutMidnight(ymd, endOfDay) {
    // UTC instant of 00:00 (or 24:00) Beirut time on a YYYY-MM-DD date
    var p = ymd.split('-').map(Number);
    var guess = Date.UTC(p[0], p[1] - 1, p[2] + (endOfDay ? 1 : 0)) - 2 * 3600e3;
    var off = new Date(guess).toLocaleString('en-US', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' });
    return guess - ((+off.slice(0, 2)) % 24) * 3600e3;
  }

  // ---------- map ----------
  var map = L.map('map', { zoomControl: true, minZoom: 7, maxZoom: 18, preferCanvas: false, attributionControl: true })
    .setView([33.87, 35.85], 9);
  map.setMaxBounds([[32.6, 34.4], [35.1, 37.2]]);
  var tileOpts = { crossOrigin: 'anonymous', maxZoom: 19 };
  var ESRI = 'Tiles &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors';
  var basemaps = {
    'Light': L.layerGroup([
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', Object.assign({ maxNativeZoom: 16, attribution: ESRI }, tileOpts)),
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}', Object.assign({ maxNativeZoom: 16 }, tileOpts))
    ]),
    'Streets': L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', Object.assign({ attribution: ESRI }, tileOpts)),
    'Dark': L.layerGroup([
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', Object.assign({ maxNativeZoom: 16, attribution: ESRI }, tileOpts)),
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}', Object.assign({ maxNativeZoom: 16 }, tileOpts))
    ]),
    'OpenStreetMap': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', Object.assign({ attribution: '&copy; OpenStreetMap contributors' }, tileOpts)),
    'Satellite': L.layerGroup([
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', Object.assign({ attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics' }, tileOpts)),
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', Object.assign({}, tileOpts))
    ]),
    'Terrain': L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', Object.assign({ subdomains: 'abc', maxZoom: 17, attribution: '&copy; OpenStreetMap contributors, SRTM &copy; OpenTopoMap (CC-BY-SA)' }, tileOpts))
  };
  var saved = localStorage.getItem('lim.basemap');
  (basemaps[saved] || basemaps['Light']).addTo(map);
  L.control.layers(basemaps, null, { position: 'topright', collapsed: window.innerWidth < 820 }).addTo(map);
  map.on('baselayerchange', function (e) { localStorage.setItem('lim.basemap', e.name); document.body.classList.toggle('dark-map', e.name === 'Dark' || e.name === 'Satellite'); });
  document.body.classList.toggle('dark-map', saved === 'Dark' || saved === 'Satellite');
  L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map);

  var cluster = L.markerClusterGroup({
    showCoverageOnHover: false, maxClusterRadius: 38, spiderfyOnMaxZoom: true,
    iconCreateFunction: function (c) {
      var n = c.getChildCount(); var s = n < 10 ? 28 : n < 50 ? 34 : 40;
      return L.divIcon({ html: '<div class="cluster" style="width:' + s + 'px;height:' + s + 'px">' + n + '</div>', className: 'marker-cluster', iconSize: [s, s] });
    }
  }).addTo(map);

  function newsIcon(inc) {
    var c = CATS[inc.category] || CATS.protest; var n = inc.source_count || 1;
    var s = n >= 3 ? 16 : n === 2 ? 14 : 12;
    return L.divIcon({ className: '', html: '<div class="pin' + (n > 1 ? ' multi' : '') + '" style="width:' + s + 'px;height:' + s + 'px;background:' + c.color + '"></div>', iconSize: [s, s], iconAnchor: [s / 2, s / 2], popupAnchor: [0, -s / 2] });
  }
  function reportIcon(r) {
    var c = CATS[r.category] || CATS.protest;
    var style = r.status === 'tentative' ? 'color:' + c.color + ';width:13px;height:13px' : 'background:' + c.color + ';width:13px;height:13px';
    return L.divIcon({ className: '', html: '<div class="rpt ' + r.status + '" style="' + style + '"></div>', iconSize: [13, 13], iconAnchor: [7, 7], popupAnchor: [0, -7] });
  }

  // ---------- popups ----------
  function sourceName(id) { var s = (state.data.sources || []).find(function (x) { return x.id === id; }); return s ? s.name : id; }
  function newsPopup(inc) {
    var c = CATS[inc.category];
    var srcs = inc.sources.slice().sort(function (a, b) { return new Date(a.posted_at) - new Date(b.posted_at); });
    var h = '<div class="pop"><span class="tag" style="background:' + c.color + '">' + esc(c.label) + '</span>' +
      '<h4>' + esc(inc.place) + '</h4>' +
      '<div class="sub">' + esc(fmtFull.format(new Date(inc.date))) + ' · ' + inc.sources.length + ' post' + (inc.sources.length > 1 ? 's' : '') + ', ' + inc.source_count + ' outlet' + (inc.source_count > 1 ? 's' : '') + '</div>';
    srcs.forEach(function (s) {
      h += '<div class="src"><div class="who"><b>' + esc(sourceName(s.source)) + '</b><span>' + esc(fmtShort.format(new Date(s.posted_at))) + (s.approx_date ? ' (approx.)' : '') + '</span></div>' +
        '<p dir="auto">' + esc(tidy(s.text)) + '</p><div class="links">' +
        (s.url ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + (s.url.indexOf('t.me/') > -1 ? 'Telegram post' : s.url.indexOf('whatsapp.com') > -1 ? 'WhatsApp channel' : 'Source') + ' &#8599;</a>' : '') +
        (s.original_url ? '<a href="' + esc(s.original_url) + '" target="_blank" rel="noopener">Original on X &#8599;</a>' : '') + '</div></div>';
    });
    h += '<div class="note">Location: ' + esc(inc.place) + ' (' + esc(inc.precision === 'spot' ? 'landmark / neighbourhood' : inc.precision === 'area' || inc.precision === 'admin' ? 'district or region — approximate' : 'town centre') + ')</div></div>';
    return h;
  }
  function reportPopup(r) {
    var c = CATS[r.category] || CATS.protest;
    return '<div class="pop"><span class="tag" style="background:' + c.color + '">' + esc(c.label) + '</span>' +
      '<h4 dir="auto">' + esc(r.title) + '</h4>' +
      '<div class="sub">' + esc(fmtFull.format(new Date(r.event_at))) + '</div>' +
      '<div class="src"><div class="who"><b>Community report</b><span>' + (r.status === 'confirmed' ? 'Confirmed by reporter' : 'Tentative') + '</span></div>' +
      (r.place ? '<p dir="auto">' + esc(r.place) + '</p>' : '') +
      (r.description ? '<p dir="auto">' + esc(r.description) + '</p>' : '') +
      (r.source_url ? '<div class="links"><a href="' + esc(r.source_url) + '" target="_blank" rel="noopener nofollow ugc">Linked source &#8599;</a></div>' : '') + '</div>' +
      '<div class="note">Submitted ' + esc(fmtShort.format(new Date(r.created_at))) + '. Not independently verified.</div></div>';
  }

  // ---------- filtering ----------
  function range() {
    var from = state.from ? beirutMidnight(state.from) : -Infinity;
    var to = state.to ? beirutMidnight(state.to, true) : Infinity;
    return [from, to];
  }
  function filtered() {
    if (!state.data) return { inc: [], rep: [] };
    var r = range(); var q = state.q.trim().toLowerCase();
    var inc = state.data.incidents.filter(function (i) {
      var t = +new Date(i.date);
      if (t < r[0] || t >= r[1]) return false;
      if (!state.cats.has(i.category)) return false;
      if (!i.sources.some(function (s) { return state.sources.has(s.source); })) return false;
      if (state.multiOnly && i.source_count < 2) return false;
      if (q && (i.place.toLowerCase().indexOf(q) < 0) && !i.sources.some(function (s) { return s.text.toLowerCase().indexOf(q) > -1; })) return false;
      return true;
    });
    var rep = (state.data.reports || []).filter(function (x) {
      var t = +new Date(x.event_at);
      if (t < r[0] || t >= r[1]) return false;
      if (x.status === 'confirmed' ? !state.showConfirmed : !state.showTentative) return false;
      if (!state.cats.has(x.category)) return false;
      if (q && ((x.title + ' ' + (x.place || '') + ' ' + (x.description || '')).toLowerCase().indexOf(q) < 0)) return false;
      return true;
    });
    return { inc: inc, rep: rep };
  }

  var markerById = {};
  function render() {
    var f = filtered();
    cluster.clearLayers(); markerById = {};
    var layers = [];
    f.inc.forEach(function (i) {
      var m = L.marker([i.lat, i.lon], { icon: newsIcon(i), title: CATS[i.category].label + ' — ' + i.place });
      m.bindPopup(function () { return newsPopup(i); }, { maxWidth: 340 });
      markerById['n' + i.id] = m; layers.push(m);
    });
    f.rep.forEach(function (r) {
      var m = L.marker([r.lat, r.lon], { icon: reportIcon(r), title: r.title });
      m.bindPopup(function () { return reportPopup(r); }, { maxWidth: 340 });
      markerById['r' + r.id] = m; layers.push(m);
    });
    cluster.addLayers(layers);
    renderCounts(); renderFeed(f); renderHistogram(f);
  }

  function renderCounts() {
    var r = range(); var cc = {}; var sc = {};
    state.data.incidents.forEach(function (i) {
      var t = +new Date(i.date); if (t < r[0] || t >= r[1]) return;
      cc[i.category] = (cc[i.category] || 0) + 1;
      new Set(i.sources.map(function (s) { return s.source; })).forEach(function (s) { sc[s] = (sc[s] || 0) + 1; });
    });
    Object.keys(CATS).forEach(function (k) { var el = $('cnt-cat-' + k); if (el) el.textContent = cc[k] || 0; });
    state.data.sources.forEach(function (s) { var el = $('cnt-src-' + s.id); if (el) el.textContent = sc[s.id] || 0; });
    var conf = 0, tent = 0;
    (state.data.reports || []).forEach(function (x) { var t = +new Date(x.event_at); if (t < r[0] || t >= r[1]) return; if (x.status === 'confirmed') conf++; else tent++; });
    $('nConfirmed').textContent = conf; $('nTentative').textContent = tent;
  }

  function renderFeed(f) {
    var items = f.inc.map(function (i) { return { k: 'n' + i.id, t: i.date, cat: i.category, place: i.place, text: tidy(i.sources[0].text), n: i.source_count, r: false }; })
      .concat(f.rep.map(function (r) { return { k: 'r' + r.id, t: r.event_at, cat: r.category, place: r.place || 'Community report', text: r.title, n: 0, r: r.status }; }))
      .sort(function (a, b) { return new Date(b.t) - new Date(a.t); });
    $('listTitle').textContent = items.length + ' on the map';
    var html = items.slice(0, 250).map(function (x) {
      var c = CATS[x.cat];
      return '<li data-k="' + x.k + '"><div class="row1"><span class="swatch' + (x.r ? ' report ' + x.r : '') + '" style="' + (x.r === 'tentative' ? 'border-color:' : 'background:') + c.color + '"></span><span class="cat" style="color:' + c.color + '">' + esc(c.label) + '</span><span class="when">' + esc(fmtShort.format(new Date(x.t))) + '</span>' +
        (x.r ? '<span class="n">' + (x.r === 'confirmed' ? 'report' : 'tentative') + '</span>' : x.n > 1 ? '<span class="n">' + x.n + ' outlets</span>' : '') + '</div>' +
        '<div class="t" dir="auto"><b>' + esc(x.place) + '</b> — ' + esc(x.text.length > 170 ? x.text.slice(0, 170) + '…' : x.text) + '</div></li>';
    }).join('');
    if (items.length > 250) html += '<li class="more">Showing the latest 250. Narrow the dates to see older entries.</li>';
    if (!items.length) html = '<li class="more">Nothing matches these filters.</li>';
    $('feed').innerHTML = html;
  }
  $('feed').addEventListener('click', function (e) {
    var li = e.target.closest('li[data-k]'); if (!li) return;
    var m = markerById[li.getAttribute('data-k')]; if (!m) return;
    if (window.innerWidth < 820) $('panel').classList.remove('open');
    cluster.zoomToShowLayer(m, function () { m.openPopup(); });
  });

  function renderHistogram(f) {
    var svg = $('histogram'); var W = svg.clientWidth || 316, H = 54;
    var r = range();
    var lo = isFinite(r[0]) ? r[0] : Math.min.apply(null, state.data.incidents.map(function (i) { return +new Date(i.date); }).concat([Date.now() - 7 * 864e5]));
    var hi = isFinite(r[1]) ? Math.min(r[1], Date.now() + 864e5) : Date.now();
    var days = []; for (var t = lo; t < hi; t += 864e5) days.push(dayKey(t + 3600e3));
    days = Array.from(new Set(days));
    if (days.length > 120) days = days.slice(-120);
    var cnt = {}, rc = {};
    f.inc.forEach(function (i) { var k = dayKey(i.date); cnt[k] = (cnt[k] || 0) + 1; });
    f.rep.forEach(function (x) { var k = dayKey(x.event_at); rc[k] = (rc[k] || 0) + 1; });
    var max = Math.max.apply(null, days.map(function (d) { return (cnt[d] || 0) + (rc[d] || 0); }).concat([1]));
    var bw = W / Math.max(days.length, 1); var top = 14, base = H - 14;
    var out = '';
    days.forEach(function (d, i) {
      var a = cnt[d] || 0, b = rc[d] || 0;
      var ha = (base - top) * a / max, hb = (base - top) * b / max;
      var x = i * bw + 0.5, w = Math.max(bw - 1.5, 1);
      out += '<rect x="' + x + '" y="' + (base - ha) + '" width="' + w + '" height="' + ha + '"><title>' + d + ': ' + a + ' incidents' + (b ? ', ' + b + ' reports' : '') + '</title></rect>';
      if (b) out += '<rect class="r" x="' + x + '" y="' + (base - ha - hb) + '" width="' + w + '" height="' + hb + '"></rect>';
    });
    out += '<line x1="0" x2="' + W + '" y1="' + base + '" y2="' + base + '" stroke="#dcd7cd"/>';
    if (days.length) {
      out += '<text x="0" y="' + (H - 2) + '">' + days[0].slice(5) + '</text>';
      out += '<text x="' + W + '" y="' + (H - 2) + '" text-anchor="end">' + days[days.length - 1].slice(5) + '</text>';
      out += '<text x="' + W + '" y="9" text-anchor="end">peak ' + max + '/day</text>';
    }
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.innerHTML = out;
  }

  // ---------- controls ----------
  function buildControls() {
    $('cats').innerHTML = Object.keys(CATS).map(function (k) {
      return '<li><label class="check"><input type="checkbox" data-cat="' + k + '" checked> <span class="swatch" style="background:' + CATS[k].color + '"></span><span>' + CATS[k].label + '</span><span class="count" id="cnt-cat-' + k + '"></span></label></li>';
    }).join('');
    $('cats').addEventListener('change', function (e) { var k = e.target.getAttribute('data-cat'); if (!k) return; e.target.checked ? state.cats.add(k) : state.cats.delete(k); render(); });

    $('sources').innerHTML = state.data.sources.map(function (s) {
      state.sources.add(s.id);
      return '<li><label class="check" title="' + esc(s.via) + '"><input type="checkbox" data-src="' + s.id + '" checked> <span>' + esc(s.name) + (s.requested ? '' : ' <small>added</small>') + '</span><span class="count" id="cnt-src-' + s.id + '"></span></label></li>';
    }).join('');
    $('sources').addEventListener('change', function (e) { var k = e.target.getAttribute('data-src'); if (!k) return; e.target.checked ? state.sources.add(k) : state.sources.delete(k); render(); });

    $('legend').innerHTML = Object.keys(CATS).map(function (k) { return '<div><span class="swatch" style="background:' + CATS[k].color + '"></span>' + CATS[k].label + '</div>'; }).join('') +
      '<div><span class="swatch report confirmed"></span>Community report</div><div><span class="swatch report tentative"></span>Tentative report</div>';
    $('reportCat').innerHTML = Object.keys(CATS).map(function (k) { return '<option value="' + k + '">' + CATS[k].label + '</option>'; }).join('');
  }
  function setPreset(days) {
    document.querySelectorAll('#presets button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-days') === String(days)); });
    var today = dayKey(Date.now());
    if (days === 'all') { state.from = null; state.to = null; $('from').value = ''; $('to').value = ''; }
    else { state.from = dayKey(Date.now() - (Number(days) - 1) * 864e5); if (Number(days) === 1) state.from = dayKey(Date.now() - 864e5); state.to = today; $('from').value = state.from; $('to').value = state.to; }
    ensureLoaded(days === 'all' ? 365 : Number(days));
    if (state.data) render();
  }
  $('presets').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) setPreset(b.getAttribute('data-days')); });
  ['from', 'to'].forEach(function (id) {
    $(id).addEventListener('change', function () {
      state[id] = $(id).value || null;
      document.querySelectorAll('#presets button').forEach(function (b) { b.classList.remove('on'); });
      if (state.from) ensureLoaded(Math.ceil((Date.now() - beirutMidnight(state.from)) / 864e5) + 1);
      render();
    });
  });
  $('multiOnly').addEventListener('change', function (e) { state.multiOnly = e.target.checked; render(); });
  $('showConfirmed').addEventListener('change', function (e) { state.showConfirmed = e.target.checked; render(); });
  $('showTentative').addEventListener('change', function (e) { state.showTentative = e.target.checked; render(); });
  var st; $('search').addEventListener('input', function (e) { clearTimeout(st); st = setTimeout(function () { state.q = e.target.value; render(); }, 150); });
  $('togglePanel').addEventListener('click', function (e) { var p = $('panel'); if (!p.classList.contains('open')) p.scrollTop = 0; p.classList.toggle('open'); e.currentTarget.blur(); });

  // ---------- data ----------
  function load(days) {
    $('updated').textContent = state.data ? 'Loading more history…' : 'Loading…';
    return fetch('/api/incidents?days=' + days).then(function (r) { return r.json(); }).then(function (d) {
      if (d.error) throw new Error(d.error);
      var first = !state.data; state.data = d; state.loadedDays = days;
      if (first) buildControls();
      var lr = d.last_refresh && d.last_refresh.at ? new Date(d.last_refresh.at) : new Date(d.generated_at);
      $('updated').textContent = d.incidents.length + ' incidents from ' + d.post_count + ' posts · updated ' + fmtShort.format(lr) + ' Beirut';
      render();
    }).catch(function (e) { $('updated').textContent = 'Could not load data (' + e.message + '). Retrying in 30 s.'; setTimeout(function () { load(days); }, 30000); });
  }
  function ensureLoaded(days) { if (days > state.loadedDays) load(Math.min(Math.max(days, 60), 730)); }
  setInterval(function () { if (!document.hidden) load(state.loadedDays || 30); }, 5 * 60 * 1000);

  // ---------- exports ----------
  function currentFeatures() {
    var f = filtered();
    return f.inc.map(function (i) {
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [i.lon, i.lat] }, properties: { kind: 'news', id: i.id, category: i.category, category_label: CATS[i.category].label, place: i.place, location_precision: i.precision, date: i.date, outlets: i.source_count, sources: i.sources.map(function (s) { return { outlet: sourceName(s.source), posted_at: s.posted_at, url: s.url, original_url: s.original_url || null, text: s.text }; }) } };
    }).concat(f.rep.map(function (r) {
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [r.lon, r.lat] }, properties: { kind: 'community_report', id: r.id, category: r.category, status: r.status, title: r.title, place: r.place, date: r.event_at, description: r.description, source_url: r.source_url } };
    }));
  }
  function download(name, text, type) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type })); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }
  function stamp() { return (state.from || 'all') + '_' + (state.to || dayKey(Date.now())); }
  $('dlGeojson').addEventListener('click', function (e) { e.preventDefault(); download('lebanon-incidents_' + stamp() + '.geojson', JSON.stringify({ type: 'FeatureCollection', features: currentFeatures() }, null, 1), 'application/geo+json'); });
  $('dlCsv').addEventListener('click', function (e) {
    e.preventDefault();
    var q = function (v) { v = v == null ? '' : String(v); return '"' + v.replace(/"/g, '""') + '"'; };
    var rows = [['kind', 'date_utc', 'category', 'place', 'lat', 'lon', 'outlets_or_status', 'source_urls', 'text']];
    currentFeatures().forEach(function (f) {
      var p = f.properties;
      rows.push([p.kind, p.date, p.category, p.place || '', f.geometry.coordinates[1], f.geometry.coordinates[0], p.kind === 'news' ? p.outlets : p.status,
        p.kind === 'news' ? p.sources.map(function (s) { return s.url; }).join(' ') : (p.source_url || ''), p.kind === 'news' ? p.sources[0].text : p.title]);
    });
    download('lebanon-incidents_' + stamp() + '.csv', '\ufeff' + rows.map(function (r) { return r.map(q).join(','); }).join('\n'), 'text/csv');
  });

  $('exportPng').addEventListener('click', function () {
    var btn = $('exportPng'); btn.disabled = true; btn.textContent = 'Exporting…';
    var head = $('exportHead');
    var f = filtered();
    var rangeTxt = (state.from ? state.from : 'Start of record') + ' to ' + (state.to ? state.to : dayKey(Date.now()));
    var cats = Object.keys(CATS).filter(function (k) { return state.cats.has(k); }).map(function (k) { return CATS[k].label; });
    head.innerHTML = '<h3>Lebanon incident map</h3><p>' + esc(rangeTxt) + ' (Beirut time) · ' + f.inc.length + ' incidents, ' + f.rep.length + ' community reports · ' +
      esc(cats.length === Object.keys(CATS).length ? 'all types' : cats.join(', ')) + '</p><p>Exported ' + esc(fmtFull.format(new Date())) + ' · sources: ' + esc(state.data.sources.filter(function (s) { return state.sources.has(s.id); }).map(function (s) { return s.name; }).join(', ')) + '</p>';
    head.hidden = false;
    var node = document.querySelector('.mapwrap');
    var skip = function (el) { return !(el.classList && (el.classList.contains('maptools') || el.classList.contains('leaflet-control-zoom') || el.classList.contains('leaflet-control-layers'))); };
    htmlToImage.toPng(node, { pixelRatio: 2, cacheBust: false, filter: skip, backgroundColor: '#e8e4dc' }).then(function (url) {
      var a = document.createElement('a'); a.href = url; a.download = 'lebanon-incident-map_' + stamp() + '.png'; a.click();
    }).catch(function (e) { alert('Image export failed: ' + e.message + '. Try the Light or OpenStreetMap basemap.'); })
      .then(function () { head.hidden = true; btn.disabled = false; btn.textContent = 'Export image'; });
  });

  // ---------- community reports ----------
  var picking = false, pickMarker = null;
  function openReport() {
    $('reportSheet').hidden = false; $('reportSheet').scrollTop = 0; picking = true; document.body.classList.add('picking');
    var now = new Date(); var p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).reduce(function (o, x) { o[x.type] = x.value; return o; }, {});
    $('reportForm').event_at.value = p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute;
    if (window.innerWidth < 820) $('panel').classList.remove('open');
  }
  function closeReport() {
    $('reportSheet').hidden = true; picking = false; document.body.classList.remove('picking');
    if (pickMarker) { map.removeLayer(pickMarker); pickMarker = null; }
    $('submitReport').disabled = true; $('pickHint').className = 'hint'; $('pickHint').textContent = 'Click the map where it is happening. You can drag the pin afterwards.';
    $('reportError').textContent = '';
  }
  $('addReport').addEventListener('click', openReport);
  $('closeReport').addEventListener('click', closeReport);
  map.on('click', function (e) {
    if (!picking) return;
    if (!pickMarker) {
      pickMarker = L.marker(e.latlng, { draggable: true, icon: L.divIcon({ className: '', html: '<div class="rpt" style="background:#1c1b19;width:16px;height:16px"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }) }).addTo(map);
    } else pickMarker.setLatLng(e.latlng);
    $('pickHint').className = 'hint ok'; $('pickHint').textContent = 'Location set (' + e.latlng.lat.toFixed(4) + ', ' + e.latlng.lng.toFixed(4) + '). Drag the pin to adjust.';
    syncSubmit();
  });
  function syncSubmit() { $('submitReport').disabled = !(pickMarker && $('reportForm').title.value.trim().length >= 4); }
  $('reportForm').title.addEventListener('input', syncSubmit);
  function beirutLocalToIso(v) {
    var d = v.split('T'); var t = d[1].split(':');
    var mid = beirutMidnight(d[0]);
    return new Date(mid + (+t[0]) * 3600e3 + (+t[1]) * 60e3).toISOString();
  }
  $('reportForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target; $('reportError').textContent = '';
    if (!pickMarker) { $('reportError').textContent = 'Click the map to set the location first.'; return; }
    if (!f.title.value.trim()) { $('reportError').textContent = 'Describe what is happening.'; return; }
    var ll = pickMarker.getLatLng();
    var body = { title: f.title.value, category: f.category.value, status: f.status.value, event_at: beirutLocalToIso(f.event_at.value), place: f.place.value, description: f.description.value, source_url: f.source_url.value, website: f.website.value, lat: ll.lat, lon: ll.lng };
    $('submitReport').disabled = true; $('submitReport').textContent = 'Submitting…';
    fetch('/api/reports', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Failed'); return j; }); })
      .then(function (j) {
        if (j.report) { state.data.reports.push(j.report); state.cats.add(j.report.category); }
        f.reset(); closeReport(); render();
        if (j.report) { var m = markerById['r' + j.report.id]; if (m) cluster.zoomToShowLayer(m, function () { m.openPopup(); }); }
      })
      .catch(function (err) { $('reportError').textContent = err.message; $('submitReport').disabled = false; })
      .then(function () { $('submitReport').textContent = 'Submit report'; });
  });

  // ---------- start ----------
  setPreset(7);
})();
