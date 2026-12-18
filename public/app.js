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
  var PRECISION = {
    corrected: 'moved by a visitor', spot: 'neighbourhood, street or landmark', town: 'town or village centre',
    city: 'city or town centre', admin: 'district centre (approximate)', area: 'region centre (approximate)'
  };
  var TZ = 'Asia/Beirut';
  var POLL_MS = 2 * 60 * 1000;
  var state = {
    data: null, from: null, to: null, fromTs: null, preset: '7', cats: new Set(Object.keys(CATS)), sources: new Set(),
    multiOnly: false, dupOnly: false, hideApprox: false, showConfirmed: true, showTentative: true, q: '', loadedDays: 0,
    seen: null, fresh: {}, lang: localStorage.getItem('lim.lang') || 'en'
  };
  var $ = function (id) { return document.getElementById(id); };
  var tidy = function (s) { return String(s || '').replace(/https?:\/\/\S+/g, '').replace(/\s{2,}/g, ' ').trim(); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); };
  var approx = function (p) { return p === 'admin' || p === 'area'; };

  // ---------- time helpers (always shown in Beirut time) ----------
  var fmtFull = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  var fmtShort = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  var fmtTime = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  var fmtDay = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  var dayKey = function (d) { return fmtDay.format(new Date(d)); };
  function beirutMidnight(ymd, endOfDay) {
    var p = ymd.split('-').map(Number);
    var guess = Date.UTC(p[0], p[1] - 1, p[2] + (endOfDay ? 1 : 0)) - 2 * 3600e3;
    var off = new Date(guess).toLocaleString('en-US', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' });
    return guess - ((+off.slice(0, 2)) % 24) * 3600e3;
  }
  function ago(t) {
    var m = Math.round((Date.now() - new Date(t)) / 60000);
    if (m < 1) return 'just now'; if (m < 60) return m + ' min ago';
    var h = Math.round(m / 60); return h < 24 ? h + ' h ago' : Math.round(h / 24) + ' d ago';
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
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}', Object.assign({ maxNativeZoom: 16, zIndex: 2 }, tileOpts))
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

  function isFresh(key, t) { return state.fresh[key] || (Date.now() - new Date(t) < 60 * 60 * 1000); }
  function newsIcon(inc) {
    var c = CATS[inc.category] || CATS.protest; var n = inc.source_count || 1;
    var s = n >= 3 ? 16 : n === 2 ? 14 : 12;
    var cls = 'pin' + (n > 1 ? ' multi' : '') + (approx(inc.precision) ? ' approx' : '') + (inc.precision === 'corrected' ? ' corr' : '') + (isFresh('n' + inc.id, inc.last || inc.date) ? ' fresh' : '');
    var style = approx(inc.precision) ? 'border-color:' + c.color + ';color:' + c.color : 'background:' + c.color + ';color:' + c.color;
    return L.divIcon({ className: '', html: '<div class="' + cls + '" style="width:' + s + 'px;height:' + s + 'px;' + style + '"></div>', iconSize: [s, s], iconAnchor: [s / 2, s / 2], popupAnchor: [0, -s / 2] });
  }
  function reportIcon(r) {
    var c = CATS[r.category] || CATS.protest;
    var style = r.status === 'tentative' ? 'color:' + c.color + ';width:13px;height:13px' : 'background:' + c.color + ';color:' + c.color + ';width:13px;height:13px';
    var cls = 'rpt ' + r.status + (r.precision === 'corrected' ? ' corr' : '') + (isFresh('r' + r.id, r.created_at) ? ' fresh' : '');
    return L.divIcon({ className: '', html: '<div class="' + cls + '" style="' + style + '"></div>', iconSize: [13, 13], iconAnchor: [7, 7], popupAnchor: [0, -7] });
  }

  // ---------- popups ----------
  function sourceName(id) { var s = (state.data.sources || []).find(function (x) { return x.id === id; }); return s ? s.name : id; }
  function incById(id) { return state.data.incidents.find(function (i) { return i.id === id; }); }
  function tgEmbed(url) { var m = /t\.me\/([A-Za-z0-9_]+)\/(\d+)/.exec(url || ''); return m ? 'https://t.me/' + m[1] + '/' + m[2] + '?embed=1&mode=tme' : null; }
  function mediaHtml(s) {
    var m = s.media || []; if (!m.length) return '';
    return '<div class="media">' + m.slice(0, 4).map(function (x) {
      if (x.type === 'video') {
        return x.url ? '<video controls preload="none" playsinline' + (x.thumb ? ' poster="' + esc(x.thumb) + '"' : '') + ' src="' + esc(x.url) + '" onerror="this.parentNode.removeChild(this)"></video>'
          : (x.thumb ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener" class="vthumb"><img loading="lazy" src="' + esc(x.thumb) + '" alt="Video still" onerror="this.parentNode.remove()"></a>' : '');
      }
      return '<a href="' + esc(x.url) + '" target="_blank" rel="noopener"><img loading="lazy" src="' + esc(x.url) + '" alt="Photo from the post" onerror="this.parentNode.remove()"></a>';
    }).join('') + '</div>';
  }
  function whyHere(x, place, precision) {
    var how = '';
    if (precision === 'corrected' && x.corrected) {
      how = 'Moved by a visitor ' + esc(ago(x.corrected.at)) + (x.corrected.count > 1 ? ' (' + x.corrected.count + ' corrections)' : '') + '.' +
        (x.corrected.note ? ' Note: “' + esc(x.corrected.note) + '”.' : '') + ' Automatic placement was ' + esc(x.corrected.original.place || 'unknown') + '.';
    } else if (x.geo_match) {
      how = 'The post names <b dir="auto">' + esc(x.geo_match) + '</b>, matched to ' + esc(place) + ' in the ' +
        (x.geo_method === 'curated' ? 'hand-checked list of Lebanese landmarks and neighbourhoods' : 'GeoNames gazetteer') + '.' +
        (x.geo_method === 'gazetteer-resolved' ? ' Several places share this name; the one nearest the other places in the post was used.' : '') +
        (x.geo_method === 'gazetteer-ambiguous' ? ' Several places share this name and the post gives no other clue, so this may be the wrong one.' : '');
    } else how = 'Placed at ' + esc(place) + ', the most specific place named in the post.';
    return '<div class="why"><div class="lbl">Why here</div><p>' + how + ' Precision: ' + esc(PRECISION[precision] || precision) + '.</p></div>';
  }
  function newsPopup(inc) {
    var c = CATS[inc.category];
    var srcs = inc.sources.slice().sort(function (a, b) { return new Date(a.posted_at) - new Date(b.posted_at); });
    var h = '<div class="pop"><span class="tag" style="background:' + c.color + '">' + esc(c.label) + '</span>' +
      '<h4>' + esc(inc.place) + '</h4>' +
      '<div class="sub">' + esc(fmtFull.format(new Date(inc.date))) + ' · ' + inc.sources.length + ' post' + (inc.sources.length > 1 ? 's' : '') + ', ' + inc.source_count + ' outlet' + (inc.source_count > 1 ? 's' : '') + '</div>';
    srcs.forEach(function (s, idx) {
      var emb = tgEmbed(s.url);
      h += '<div class="src"><div class="who"><b>' + esc(sourceName(s.source)) + '</b><span>' + esc(fmtShort.format(new Date(s.posted_at))) + (s.approx_date ? ' (approx.)' : '') + '</span></div>' +
        '<p dir="auto" class="txt">' + esc(tidy(s.text)) + '</p><div class="tr" hidden></div>' + mediaHtml(s) +
        '<div class="links">' +
        '<button type="button" class="lnk" data-act="translate">Translate</button>' +
        (emb ? '<button type="button" class="lnk" data-act="embed" data-src="' + esc(emb) + '">Show post with media</button>' : '') +
        (s.url ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + (s.url.indexOf('t.me/') > -1 ? 'Telegram' : s.url.indexOf('whatsapp.com') > -1 ? 'WhatsApp channel' : 'Source') + ' &#8599;</a>' : '') +
        (s.original_url ? '<a href="' + esc(s.original_url) + '" target="_blank" rel="noopener">Original on X &#8599;</a>' : '') + '</div><div class="embed" hidden></div></div>';
    });
    if (inc.possible_duplicates && inc.possible_duplicates.length) {
      h += '<div class="dups"><div class="lbl">Possible duplicate of</div>' + inc.possible_duplicates.map(function (d) {
        var o = incById(d.id); if (!o) return '';
        return '<div class="dup"><button type="button" class="lnk" data-act="goto" data-k="n' + esc(o.id) + '">' + esc(CATS[o.category].label) + ' · ' + esc(o.place) + ' · ' + esc(fmtShort.format(new Date(o.date))) + ' · ' + esc(o.sources.map(function (s) { return sourceName(s.source); }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(', ')) + '</button><small>' + esc(d.why) + '</small></div>';
      }).join('') + '</div>';
    }
    h += whyHere(inc, inc.place, inc.precision);
    h += '<div class="actions"><button type="button" class="lnk strong" data-act="correct" data-k="n' + esc(inc.id) + '">Wrong location? Drag it to the right place</button></div></div>';
    return h;
  }
  function reportPopup(r) {
    var c = CATS[r.category] || CATS.protest;
    return '<div class="pop"><span class="tag" style="background:' + c.color + '">' + esc(c.label) + '</span>' +
      '<h4 dir="auto">' + esc(r.title) + '</h4>' +
      '<div class="sub">' + esc(fmtFull.format(new Date(r.event_at))) + '</div>' +
      '<div class="src"><div class="who"><b>Community report</b><span>' + (r.status === 'confirmed' ? 'Confirmed by reporter' : 'Tentative') + '</span></div>' +
      (r.place ? '<p dir="auto" class="txt">' + esc(r.place) + '</p>' : '') +
      (r.description ? '<p dir="auto" class="txt">' + esc(r.description) + '</p>' : '') + '<div class="tr" hidden></div>' +
      '<div class="links"><button type="button" class="lnk" data-act="translate">Translate</button>' +
      (r.source_url ? '<a href="' + esc(r.source_url) + '" target="_blank" rel="noopener nofollow ugc">Linked source &#8599;</a>' : '') + '</div></div>' +
      (r.precision === 'corrected' ? whyHere(r, r.place, 'corrected') : '') +
      '<div class="note">Submitted ' + esc(fmtShort.format(new Date(r.created_at))) + '. Not independently verified.</div>' +
      '<div class="actions"><button type="button" class="lnk strong" data-act="correct" data-k="r' + esc(r.id) + '">Wrong location? Drag it to the right place</button></div></div>';
  }

  // keep an open popup fully on screen after its content grows (translation, embedded post)
  var openPopup = null;
  map.on('popupopen', function (e) { openPopup = e.popup; });
  map.on('popupclose', function (e) { if (openPopup === e.popup) openPopup = null; });
  // Re-measure and re-pan the open popup WITHOUT rebuilding it. (Leaflet's popup.update() re-runs the
  // content function, which threw away translations and embedded posts as soon as they were inserted.)
  function relayout() {
    var p = openPopup; if (!p || !p._map) return;
    if (p._updateLayout && p._updatePosition) { p._updateLayout(); p._updatePosition(); if (p._adjustPan) p._adjustPan(); }
  }
  // ---------- translation: replaces the post text in place; "Show original" puts it back ----------
  // Once someone translates a post, later popups are translated automatically until they choose "Show original".
  var trCache = {};
  var AR = /[\u0600-\u06FF]/;
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  state.autoTr = lsGet('lim.autotr') === '1';
  function setAutoTr(on) { state.autoTr = on; lsSet('lim.autotr', on ? '1' : '0'); }
  function trButton(box) { return box.querySelector('[data-act=translate]'); }
  function showOriginal(box) {
    Array.prototype.forEach.call(box.querySelectorAll('.txt'), function (p) {
      if (p.hasAttribute('data-orig')) { p.textContent = p.getAttribute('data-orig'); p.removeAttribute('lang'); p.classList.remove('translated'); }
    });
    box.removeAttribute('data-tr');
    var out = box.querySelector('.tr'); if (out) { out.hidden = true; out.innerHTML = ''; }
    var b = trButton(box); if (b) { b.textContent = 'Translate'; b.disabled = false; }
    relayout();
  }
  function translateOne(text, lang) {
    var key = lang + '|' + text;
    if (trCache[key]) return Promise.resolve(trCache[key]);
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 15000) : null;
    return fetch('/api/translate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: text, to: lang }), signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok || j.error || typeof j.text !== 'string') throw new Error(j.error || ('HTTP ' + r.status)); return j; }); })
      .then(function (j) { if (timer) clearTimeout(timer); trCache[key] = j; return j; },
        function (e) { if (timer) clearTimeout(timer); throw e; });
  }
  function translateBox(box) {
    var lang = state.lang, b = trButton(box), out = box.querySelector('.tr');
    var ps = Array.prototype.filter.call(box.querySelectorAll('.txt'), function (p) {
      if (!p.hasAttribute('data-orig')) p.setAttribute('data-orig', p.textContent);
      var t = p.getAttribute('data-orig');
      return !!t.trim();
    });
    if (!ps.length || box.getAttribute('data-busy')) return;
    box.setAttribute('data-busy', '1');
    if (b) { b.disabled = true; b.textContent = 'Translating…'; }
    var engine = '';
    Promise.all(ps.map(function (p) {
      return translateOne(p.getAttribute('data-orig'), lang).then(function (j) {
        engine = j.engine; p.textContent = j.text; p.setAttribute('lang', lang); p.classList.add('translated');
      });
    })).then(function () {
      box.setAttribute('data-tr', lang);
      out.hidden = false;
      out.innerHTML = '<small>Machine translation' + (engine && engine !== 'none' ? ' (' + esc(engine) + ')' : '') + '. Check the original before relying on details.</small>';
      if (b) b.textContent = 'Show original';
    }).catch(function () {
      showOriginal(box);
      var text = ps.map(function (p) { return p.getAttribute('data-orig'); }).join('\n');
      out.hidden = false;
      out.innerHTML = '<small>Translation failed. <a target="_blank" rel="noopener" href="https://translate.google.com/?sl=auto&tl=' + lang + '&op=translate&text=' + encodeURIComponent(text.slice(0, 1500)) + '">Open in Google Translate &#8599;</a></small>';
    }).then(function () { box.removeAttribute('data-busy'); if (b) b.disabled = false; relayout(); });
  }
  // auto-translate a newly opened popup when the visitor has chosen translation
  map.on('popupopen', function (e) {
    if (!state.autoTr) return;
    var el = e.popup.getElement(); if (!el) return;
    Array.prototype.forEach.call(el.querySelectorAll('.src'), function (box) {
      var t = Array.prototype.map.call(box.querySelectorAll('.txt'), function (p) { return p.textContent; }).join(' ');
      if (state.lang === 'ar' ? !AR.test(t) : AR.test(t) || state.lang !== 'en') translateBox(box);
    });
  });
  // popup actions: translate, embed, jump to duplicate, correct location
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]'); if (!b) return;
    var act = b.getAttribute('data-act');
    if (act === 'translate') {
      var box = b.closest('.src');
      if (box.getAttribute('data-tr') === state.lang) { showOriginal(box); setAutoTr(false); return; }
      setAutoTr(true);
      translateBox(box);
    } else if (act === 'embed') {
      var holder = b.closest('.src').querySelector('.embed');
      if (!holder.hidden) { holder.hidden = true; holder.innerHTML = ''; b.textContent = 'Show post with media'; relayout(); return; }
      holder.hidden = false; b.textContent = 'Hide post';
      holder.innerHTML = '<iframe src="' + esc(b.getAttribute('data-src')) + '" loading="lazy" title="Original post" referrerpolicy="no-referrer"></iframe>';
      relayout();
    } else if (act === 'goto') {
      var m = markerById[b.getAttribute('data-k')];
      if (m) { map.closePopup(); cluster.zoomToShowLayer(m, function () { m.openPopup(); }); }
      else alert('That incident is outside the current filters.');
    } else if (act === 'correct') {
      startCorrection(b.getAttribute('data-k'));
    }
  });

  // ---------- filtering ----------
  function range() {
    var from = state.fromTs != null ? state.fromTs : state.from ? beirutMidnight(state.from) : -Infinity;
    var to = state.fromTs != null ? Infinity : state.to ? beirutMidnight(state.to, true) : Infinity;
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
      if (state.dupOnly && !(i.possible_duplicates && i.possible_duplicates.length)) return false;
      if (state.hideApprox && approx(i.precision)) return false;
      if (q && (i.place.toLowerCase().indexOf(q) < 0) && !i.sources.some(function (s) { return s.text.toLowerCase().indexOf(q) > -1; })) return false;
      return true;
    });
    var rep = (state.data.reports || []).filter(function (x) {
      var t = +new Date(x.event_at);
      if (t < r[0] || t >= r[1]) return false;
      if (x.status === 'confirmed' ? !state.showConfirmed : !state.showTentative) return false;
      if (!state.cats.has(x.category)) return false;
      if (state.dupOnly) return false;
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
      m.bindPopup(function () { return newsPopup(i); }, { maxWidth: 360, autoPanPaddingTopLeft: [20, 64], autoPanPaddingBottomRight: [20, 30] });
      markerById['n' + i.id] = m; layers.push(m);
    });
    f.rep.forEach(function (r) {
      var m = L.marker([r.lat, r.lon], { icon: reportIcon(r), title: r.title });
      m.bindPopup(function () { return reportPopup(r); }, { maxWidth: 360, autoPanPaddingTopLeft: [20, 64], autoPanPaddingBottomRight: [20, 30] });
      markerById['r' + r.id] = m; layers.push(m);
    });
    cluster.addLayers(layers);
    renderCounts(); renderFeed(f); renderHistogram(f);
  }

  function renderCounts() {
    var r = range(); var cc = {}; var sc = {}; var dups = 0;
    state.data.incidents.forEach(function (i) {
      var t = +new Date(i.date); if (t < r[0] || t >= r[1]) return;
      cc[i.category] = (cc[i.category] || 0) + 1;
      if (i.possible_duplicates && i.possible_duplicates.length) dups++;
      new Set(i.sources.map(function (s) { return s.source; })).forEach(function (s) { sc[s] = (sc[s] || 0) + 1; });
    });
    Object.keys(CATS).forEach(function (k) { var el = $('cnt-cat-' + k); if (el) el.textContent = cc[k] || 0; });
    state.data.sources.forEach(function (s) { var el = $('cnt-src-' + s.id); if (el) el.textContent = sc[s.id] || 0; });
    $('nDups').textContent = dups;
    var conf = 0, tent = 0;
    (state.data.reports || []).forEach(function (x) { var t = +new Date(x.event_at); if (t < r[0] || t >= r[1]) return; if (x.status === 'confirmed') conf++; else tent++; });
    $('nConfirmed').textContent = conf; $('nTentative').textContent = tent;
  }

  function renderFeed(f) {
    var items = f.inc.map(function (i) { return { k: 'n' + i.id, t: i.date, last: i.last, cat: i.category, place: i.place, text: tidy(i.sources[0].text), n: i.source_count, r: false, dup: i.possible_duplicates && i.possible_duplicates.length, ap: approx(i.precision), media: i.sources.some(function (s) { return s.media && s.media.length; }) }; })
      .concat(f.rep.map(function (r) { return { k: 'r' + r.id, t: r.event_at, last: r.created_at, cat: r.category, place: r.place || 'Community report', text: r.title, n: 0, r: r.status }; }))
      .sort(function (a, b) { return new Date(b.t) - new Date(a.t); });
    $('listTitle').textContent = items.length + ' on the map';
    var html = items.slice(0, 250).map(function (x) {
      var c = CATS[x.cat];
      var tags = (state.fresh[x.k] ? '<span class="flag new">new</span>' : '') + (x.dup ? '<span class="flag">possible duplicate</span>' : '') + (x.ap ? '<span class="flag">approx. location</span>' : '') + (x.media ? '<span class="flag">media</span>' : '');
      return '<li data-k="' + x.k + '"><div class="row1"><span class="swatch' + (x.r ? ' report ' + x.r : '') + '" style="' + (x.r === 'tentative' ? 'border-color:' : 'background:') + c.color + '"></span><span class="cat" style="color:' + c.color + '">' + esc(c.label) + '</span><span class="when">' + esc(fmtShort.format(new Date(x.t))) + '</span>' +
        (x.r ? '<span class="n">' + (x.r === 'confirmed' ? 'report' : 'tentative') + '</span>' : x.n > 1 ? '<span class="n">' + x.n + ' outlets</span>' : '') + '</div>' +
        '<div class="t" dir="auto"><b>' + esc(x.place) + '</b> — ' + esc(x.text.length > 170 ? x.text.slice(0, 170) + '…' : x.text) + '</div>' + (tags ? '<div class="tags">' + tags + '</div>' : '') + '</li>';
    }).join('');
    if (items.length > 250) html += '<li class="more">Showing the latest 250. Narrow the dates to see older entries.</li>';
    if (!items.length) html = '<li class="more">Nothing matches these filters' + (state.preset === 'today' ? ' yet today' : '') + '.</li>';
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
      return '<li><label class="check" title="' + esc(s.via) + '"><input type="checkbox" data-src="' + s.id + '" checked> <span>' + esc(s.name) + (s.requested ? '' : ' <small>added</small>') + (s.kind === 'import' ? ' <small>import only</small>' : '') + '</span><span class="count" id="cnt-src-' + s.id + '"></span></label></li>';
    }).join('');
    $('sources').addEventListener('change', function (e) { var k = e.target.getAttribute('data-src'); if (!k) return; e.target.checked ? state.sources.add(k) : state.sources.delete(k); render(); });

    $('legend').innerHTML = Object.keys(CATS).map(function (k) { return '<div><span class="swatch" style="background:' + CATS[k].color + '"></span>' + CATS[k].label + '</div>'; }).join('') +
      '<div><span class="swatch hollow"></span>Approximate (district / region)</div><div><span class="swatch corr"></span>Moved by a visitor</div>' +
      '<div><span class="swatch report confirmed"></span>Community report</div><div><span class="swatch report tentative"></span>Tentative report</div>';
    $('reportCat').innerHTML = Object.keys(CATS).map(function (k) { return '<option value="' + k + '">' + CATS[k].label + '</option>'; }).join('');
  }
  function setCats(list) {
    state.cats = new Set(list);
    document.querySelectorAll('#cats input[data-cat]').forEach(function (i) { i.checked = state.cats.has(i.getAttribute('data-cat')); });
    if (state.data) render();
  }
  $('onlyStreet').addEventListener('click', function () { setCats(['protest', 'roadblock']); });
  $('allTypes').addEventListener('click', function () { setCats(Object.keys(CATS)); });

  function setPreset(p) {
    state.preset = p;
    document.querySelectorAll('#presets button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-days') === String(p)); });
    var today = dayKey(Date.now());
    state.fromTs = null;
    if (p === 'all') { state.from = null; state.to = null; }
    else if (p === 'today') { state.from = today; state.to = today; }
    else if (p === '24h') { state.fromTs = Date.now() - 864e5; state.from = dayKey(state.fromTs); state.to = today; }
    else { state.from = dayKey(Date.now() - (Number(p) - 1) * 864e5); state.to = today; }
    $('from').value = state.from || ''; $('to').value = state.to || '';
    ensureLoaded(p === 'all' ? 365 : p === 'today' || p === '24h' ? 2 : Number(p));
    if (state.data) render();
  }
  $('presets').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) setPreset(b.getAttribute('data-days')); });
  ['from', 'to'].forEach(function (id) {
    $(id).addEventListener('change', function () {
      state[id] = $(id).value || null; state.fromTs = null; state.preset = 'custom';
      document.querySelectorAll('#presets button').forEach(function (b) { b.classList.remove('on'); });
      if (state.from) ensureLoaded(Math.ceil((Date.now() - beirutMidnight(state.from)) / 864e5) + 1);
      render();
    });
  });
  $('multiOnly').addEventListener('change', function (e) { state.multiOnly = e.target.checked; render(); });
  $('dupOnly').addEventListener('change', function (e) { state.dupOnly = e.target.checked; render(); });
  $('hideApprox').addEventListener('change', function (e) { state.hideApprox = e.target.checked; render(); });
  $('showConfirmed').addEventListener('change', function (e) { state.showConfirmed = e.target.checked; render(); });
  $('showTentative').addEventListener('change', function (e) { state.showTentative = e.target.checked; render(); });
  $('lang').value = state.lang;
  $('lang').addEventListener('change', function (e) { state.lang = e.target.value; localStorage.setItem('lim.lang', state.lang); });
  var st; $('search').addEventListener('input', function (e) { clearTimeout(st); st = setTimeout(function () { state.q = e.target.value; render(); }, 150); });
  $('togglePanel').addEventListener('click', function (e) { var p = $('panel'); if (!p.classList.contains('open')) p.scrollTop = 0; p.classList.toggle('open'); e.currentTarget.blur(); });

  // ---------- method dialog ----------
  function openMethod(e) { if (e) e.preventDefault(); var d = $('method'); if (d.showModal) d.showModal(); else d.setAttribute('open', ''); }
  document.querySelectorAll('[data-open="method"]').forEach(function (a) { a.addEventListener('click', openMethod); });
  $('closeMethod').addEventListener('click', function () { $('method').close(); if (location.hash === '#method') history.replaceState(null, '', location.pathname); });
  if (location.hash === '#method') openMethod();

  // ---------- data & live updates ----------
  var loading = false;
  function toast(msg) { var t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 7000); }
  function keysOf(d) {
    var s = new Set();
    d.incidents.forEach(function (i) { s.add('n' + i.id + ':' + i.sources.length); });
    (d.reports || []).forEach(function (r) { s.add('r' + r.id + ':1'); });
    return s;
  }
  function load(days, manual) {
    if (loading) return Promise.resolve(); loading = true;
    var btn = $('refreshBtn');
    if (manual) { btn.disabled = true; btn.textContent = 'Checking sources…'; }
    else if (!state.data) $('updated').textContent = 'Loading…';
    return fetch('/api/incidents?days=' + days + (manual ? '&refresh=1' : ''), manual ? { cache: 'no-store' } : {}).then(function (r) { return r.json(); }).then(function (d) {
      if (d.error) throw new Error(d.error);
      var first = !state.data;
      var keys = keysOf(d); var added = 0;
      if (state.seen) {
        keys.forEach(function (k) { if (!state.seen.has(k)) { state.fresh[k.split(':')[0]] = Date.now(); added++; } });
      }
      state.seen = keys;
      state.data = d; state.loadedDays = Math.max(days, state.loadedDays);
      if (first) buildControls();
      updateStatus();
      render();
      if (!first && added) toast(added + ' new or updated ' + (added === 1 ? 'item' : 'items') + ' since your last check');
      else if (manual) toast(d.throttled ? 'Sources were checked seconds ago. Nothing new.' : 'Sources checked. Nothing new.');
    }).catch(function (e) {
      $('updated').textContent = 'Could not load data (' + e.message + '). Retrying shortly.';
    }).then(function () { loading = false; btn.disabled = false; btn.textContent = 'Refresh sources'; });
  }
  function updateStatus() {
    var d = state.data; if (!d) return;
    var lr = d.last_refresh && d.last_refresh.at ? new Date(d.last_refresh.at) : new Date(d.generated_at);
    var failed = d.last_refresh && d.last_refresh.status ? Object.keys(d.last_refresh.status).filter(function (k) { return d.last_refresh.status[k] && d.last_refresh.status[k].ok === false; }) : [];
    $('updated').innerHTML = '<span class="live"></span>Sources checked ' + esc(fmtTime.format(lr)) + ' Beirut (' + esc(ago(lr)) + ') · ' + d.incidents.length + ' incidents from ' + d.post_count + ' posts' +
      (failed.length ? '<br>Not reachable on last check: ' + esc(failed.map(sourceName).join(', ')) : '');
  }
  function ensureLoaded(days) { if (days > state.loadedDays) load(Math.min(Math.max(days, 30), 730)); }
  $('refreshBtn').addEventListener('click', function () { load(state.loadedDays || 30, true); });
  setInterval(function () { if (!document.hidden) load(state.loadedDays || 30); else updateStatus(); }, POLL_MS);
  setInterval(updateStatus, 30000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden && state.data && Date.now() - new Date(state.data.generated_at) > POLL_MS) load(state.loadedDays || 30); });

  // ---------- exports ----------
  function currentFeatures() {
    var f = filtered();
    return f.inc.map(function (i) {
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [i.lon, i.lat] }, properties: { kind: 'news', id: i.id, category: i.category, category_label: CATS[i.category].label, place: i.place, location_precision: i.precision, location_matched_text: i.geo_match || null, location_method: i.geo_method || null, corrected: !!i.corrected, date: i.date, outlets: i.source_count,
        possible_duplicate_of: (i.possible_duplicates || []).map(function (d) { return d.id; }),
        sources: i.sources.map(function (s) { return { outlet: sourceName(s.source), posted_at: s.posted_at, approx_date: !!s.approx_date, url: s.url, original_url: s.original_url || null, media: (s.media || []).map(function (m) { return m.url || m.thumb; }).filter(Boolean), text: s.text }; }) } };
    }).concat(f.rep.map(function (r) {
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [r.lon, r.lat] }, properties: { kind: 'community_report', id: r.id, category: r.category, status: r.status, title: r.title, place: r.place, date: r.event_at, submitted_at: r.created_at, description: r.description, source_url: r.source_url, corrected: !!r.corrected } };
    }));
  }
  function download(name, blob) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
  function stamp() { return (state.from || 'all') + '_' + (state.to || dayKey(Date.now())); }
  var bt = function (t) { return t ? fmtFull.format(new Date(t)) : ''; };
  function tableRows() {
    var inc = [['Incident ID', 'Date (Beirut)', 'Type', 'Place', 'Latitude', 'Longitude', 'Location precision', 'Words that placed it', 'Moved by visitor', 'Outlets', 'Posts', 'Possible duplicate of', 'Source links', 'First post text']];
    var posts = [['Incident ID', 'Outlet', 'Posted (Beirut)', 'Date approximate', 'Type', 'Place', 'Link', 'Original on X', 'Media links', 'Text']];
    var rep = [['Report ID', 'When (Beirut)', 'Submitted (Beirut)', 'Status', 'Type', 'Title', 'Place', 'Latitude', 'Longitude', 'Details', 'Linked source', 'Moved by visitor']];
    var f = filtered();
    f.inc.forEach(function (i) {
      inc.push([i.id, bt(i.date), CATS[i.category].label, i.place, i.lat, i.lon, PRECISION[i.precision] || i.precision, i.geo_match || '', i.corrected ? 'yes' : '', i.source_count, i.sources.length,
        (i.possible_duplicates || []).map(function (d) { return d.id; }).join(' '), i.sources.map(function (s) { return s.url; }).join(' '), i.sources[0].text]);
      i.sources.forEach(function (s) { posts.push([i.id, sourceName(s.source), bt(s.posted_at), s.approx_date ? 'yes' : '', CATS[i.category].label, i.place, s.url || '', s.original_url || '', (s.media || []).map(function (m) { return m.url || m.thumb; }).filter(Boolean).join(' '), s.text]); });
    });
    f.rep.forEach(function (r) { rep.push([r.id, bt(r.event_at), bt(r.created_at), r.status, CATS[r.category].label, r.title, r.place || '', r.lat, r.lon, r.description || '', r.source_url || '', r.corrected ? 'yes' : '']); });
    return { inc: inc, posts: posts, rep: rep };
  }
  function loadScript(src) { return new Promise(function (ok, bad) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { bad(new Error('Could not load ' + src)); }; document.head.appendChild(s); }); }
  function exportXlsx() {
    var go = function () {
      var t = tableRows(); var wb = XLSX.utils.book_new();
      var add = function (rows, name, widths) { var ws = XLSX.utils.aoa_to_sheet(rows); ws['!cols'] = widths.map(function (w) { return { wch: w }; }); ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length - 1, c: rows[0].length - 1 } }) }; XLSX.utils.book_append_sheet(wb, ws, name); };
      add(t.inc, 'Incidents', [10, 24, 20, 28, 10, 10, 26, 22, 10, 8, 7, 18, 40, 80]);
      add(t.posts, 'Posts', [10, 20, 24, 10, 20, 28, 36, 30, 40, 90]);
      add(t.rep, 'Community reports', [36, 24, 24, 10, 20, 40, 24, 10, 10, 60, 36, 10]);
      add([['Lebanon Incident Map export'], ['Exported', fmtFull.format(new Date()) + ' Beirut'], ['Dates', (state.from || 'start of record') + ' to ' + (state.to || dayKey(Date.now()))],
        ['Types', Object.keys(CATS).filter(function (k) { return state.cats.has(k); }).map(function (k) { return CATS[k].label; }).join(', ')],
        ['Sources', state.data.sources.filter(function (s) { return state.sources.has(s.id); }).map(function (s) { return s.name; }).join(', ')],
        ['Site', location.origin], ['Code', 'https://github.com/dziegler991/lebanon-incident-map'],
        ['Note', 'Locations are the most specific place named in each post, not exact addresses. Community reports are not verified.']], 'About', [14, 100]);
      XLSX.writeFile(wb, 'lebanon-incidents_' + stamp() + '.xlsx');
    };
    (window.XLSX ? Promise.resolve() : loadScript('https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js')).then(go).catch(function (e) { alert(e.message); });
  }
  document.querySelectorAll('[data-export]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault(); var k = a.getAttribute('data-export'); var menu = a.closest('details'); if (menu) menu.open = false;
      if (k === 'xlsx') exportXlsx();
      else if (k === 'geojson') download('lebanon-incidents_' + stamp() + '.geojson', new Blob([JSON.stringify({ type: 'FeatureCollection', features: currentFeatures() }, null, 1)], { type: 'application/geo+json' }));
      else if (k === 'csv') {
        var q = function (v) { v = v == null ? '' : String(v); return '"' + v.replace(/"/g, '""') + '"'; };
        var t = tableRows();
        download('lebanon-incidents_' + stamp() + '.csv', new Blob(['\ufeff' + t.inc.map(function (r) { return r.map(q).join(','); }).join('\n')], { type: 'text/csv' }));
      } else if (k === 'png') exportPng();
    });
  });

  function exportPng() {
    var head = $('exportHead');
    var f = filtered();
    var rangeTxt = state.preset === 'today' ? 'Today, ' + dayKey(Date.now()) : (state.from ? state.from : 'Start of record') + ' to ' + (state.to ? state.to : dayKey(Date.now()));
    var cats = Object.keys(CATS).filter(function (k) { return state.cats.has(k); }).map(function (k) { return CATS[k].label; });
    head.innerHTML = '<h3>Lebanon incident map</h3><p>' + esc(rangeTxt) + ' (Beirut time) · ' + f.inc.length + ' incidents, ' + f.rep.length + ' community reports · ' +
      esc(cats.length === Object.keys(CATS).length ? 'all types' : cats.join(', ')) + '</p><p>Exported ' + esc(fmtFull.format(new Date())) + ' · sources: ' + esc(state.data.sources.filter(function (s) { return state.sources.has(s.id); }).map(function (s) { return s.name; }).join(', ')) + '</p>';
    head.hidden = false;
    var node = document.querySelector('.mapwrap');
    var skip = function (el) { return !(el.classList && (el.classList.contains('maptools') || el.classList.contains('leaflet-control-zoom') || el.classList.contains('leaflet-control-layers') || el.classList.contains('toast'))); };
    htmlToImage.toPng(node, { pixelRatio: 2, cacheBust: false, filter: skip, backgroundColor: '#e8e4dc' }).then(function (url) {
      var a = document.createElement('a'); a.href = url; a.download = 'lebanon-incident-map_' + stamp() + '.png'; a.click();
    }).catch(function (e) { alert('Image export failed: ' + e.message + '. Try the Light or OpenStreetMap basemap.'); })
      .then(function () { head.hidden = true; });
  }

  // ---------- location corrections (drag and drop) ----------
  var corr = null; // { key, pin }
  function startCorrection(key) {
    cancelReportIfOpen();
    var isNews = key[0] === 'n'; var id = key.slice(1);
    var item = isNews ? incById(id) : (state.data.reports || []).find(function (r) { return r.id === id; });
    if (!item) return;
    map.closePopup(); if (corr) endCorrection();
    var pin = L.marker([item.lat, item.lon], { draggable: true, autoPan: true, zIndexOffset: 1000, icon: L.divIcon({ className: '', html: '<div class="corrpin"></div>', iconSize: [22, 22], iconAnchor: [11, 11] }) }).addTo(map);
    corr = { key: key, pin: pin, item: item, isNews: isNews, moved: false };
    pin.on('dragend', function () { corr.moved = true; syncCorr(); });
    $('corrWhat').textContent = (isNews ? CATS[item.category].label + ' · ' + item.place : item.title) + ' — ' + fmtShort.format(new Date(isNews ? item.date : item.event_at));
    $('corrForm').reset(); $('corrError').textContent = '';
    $('corrSheet').hidden = false; document.body.classList.add('picking');
    if (window.innerWidth < 820) $('panel').classList.remove('open');
    map.setView([item.lat, item.lon], Math.max(map.getZoom(), 14), { animate: false });
    if (window.innerWidth < 820) { var sh = $('corrSheet').offsetHeight; map.panBy([0, Math.round(sh / 2) + 10], { animate: false }); }
    syncCorr();
  }
  function syncCorr() {
    if (!corr) return;
    var ll = corr.pin.getLatLng();
    $('corrHint').className = 'hint' + (corr.moved ? ' ok' : '');
    $('corrHint').textContent = corr.moved ? 'New position ' + ll.lat.toFixed(5) + ', ' + ll.lng.toFixed(5) + '. Drag again or click the map to adjust.' : 'Drag the black pin (or click the map) to where this actually happened. Zoom in and switch to Satellite or Streets for street-level accuracy.';
    $('saveCorr').disabled = !corr.moved;
  }
  function endCorrection() { if (corr) map.removeLayer(corr.pin); corr = null; $('corrSheet').hidden = true; document.body.classList.remove('picking'); }
  $('cancelCorr').addEventListener('click', endCorrection);
  $('closeCorr').addEventListener('click', endCorrection);
  $('corrForm').addEventListener('submit', function (e) {
    e.preventDefault(); if (!corr) return;
    var f = e.target; var ll = corr.pin.getLatLng(); var c = corr;
    var body = { lat: ll.lat, lon: ll.lng, place: f.place.value, note: f.note.value, website: f.website.value };
    if (c.isNews) body.post_ids = c.item.sources.map(function (s) { return s.id; }); else body.report_id = c.item.id;
    $('saveCorr').disabled = true; $('saveCorr').textContent = 'Saving…';
    fetch('/api/corrections', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Failed'); return j; }); })
      .then(function (j) {
        var it = c.item; var orig = it.corrected ? it.corrected.original : { lat: it.lat, lon: it.lon, place: it.place };
        it.corrected = { at: j.correction ? j.correction.created_at : new Date().toISOString(), count: (it.corrected ? it.corrected.count : 0) + 1, note: body.note || null, original: orig };
        it.lat = ll.lat; it.lon = ll.lng; it.precision = 'corrected'; if (body.place) it.place = body.place;
        endCorrection(); render(); toast('Thanks. The location is updated for everyone.');
        var m = markerById[c.key]; if (m) cluster.zoomToShowLayer(m, function () { m.openPopup(); });
      })
      .catch(function (err) { $('corrError').textContent = err.message; $('saveCorr').disabled = false; })
      .then(function () { $('saveCorr').textContent = 'Save location'; });
  });

  // ---------- community reports ----------
  var picking = false, pickMarker = null;
  function cancelReportIfOpen() { if (!$('reportSheet').hidden) closeReport(); }
  function openReport() {
    if (corr) endCorrection();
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
    if (corr) { corr.pin.setLatLng(e.latlng); corr.moved = true; syncCorr(); return; }
    if (!picking) return;
    if (!pickMarker) {
      pickMarker = L.marker(e.latlng, { draggable: true, icon: L.divIcon({ className: '', html: '<div class="rpt" style="background:#1c1b19;width:16px;height:16px"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }) }).addTo(map);
      pickMarker.on('dragend', function () { var ll = pickMarker.getLatLng(); $('pickHint').textContent = 'Location set (' + ll.lat.toFixed(4) + ', ' + ll.lng.toFixed(4) + '). Drag the pin to adjust.'; });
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
        if (j.report) { state.data.reports.push(j.report); state.cats.add(j.report.category); if (state.seen) state.seen.add('r' + j.report.id + ':1'); }
        f.reset(); closeReport(); render();
        if (j.report) { var m = markerById['r' + j.report.id]; if (m) cluster.zoomToShowLayer(m, function () { m.openPopup(); }); }
      })
      .catch(function (err) { $('reportError').textContent = err.message; $('submitReport').disabled = false; })
      .then(function () { $('submitReport').textContent = 'Submit report'; });
  });

  // ---------- start ----------
  load(30).then(function () { setPreset(state.preset); });
  setPreset('7');
})();
