/* NIOgrid – Panel-Logik (Illustrator-CEP-Panel oder normaler Browser) */
(function () {
  'use strict';

  var NG = window.NIOgrid;
  var WEB = window.NIOgridWeb;
  var IN_AI = !!(window.__adobe_cep__);
  var VERSION = '1.8.2';
  var SPACE_KEY = 'niogrid.space';
  var STORE_KEY = 'niogrid.v1';
  var UI_KEY = 'niogrid.ui';
  var BUILTIN = ['circle', 'square', 'diamond', 'cross'];

  var $ = function (id) { return document.getElementById(id); };

  /* ---------- Zustand ---------- */
  var params = loadParams();
  var work = null;            // { width, height, data } verkleinertes Bild
  var imageInfo = null;       // { name, source: 'file'|'selection'|'raster', bounds, cacheFile }
  var bound = null;           // ausgewähltes, früher gezeichnetes Raster: { id, target, live }
  var lastDrawn = null;       // zuletzt gezeichnet: { id, target } (nicht erneut laden)
  var lastGrid = null;
  var live = { on: false, busy: false, dirty: false, timer: null, target: undefined };
  var docSpace = 'CMYK';      // Farbmodus des aktiven Illustrator-Dokuments (Browser: frei wählbar)
  if (!IN_AI) { try { docSpace = localStorage.getItem(SPACE_KEY) === 'RGB' ? 'RGB' : 'CMYK'; } catch (e) { /* Standard */ } }
  var editing = null;         // aktives Farbfeld: {kind:'palette', index} | {kind:'single'} | {kind:'bg'}

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function loadParams() {
    var p = clone(NG.DEFAULTS);
    try {
      var saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (saved) Object.keys(saved).forEach(function (k) { p[k] = saved[k]; });
    } catch (e) { /* ignorieren */ }
    if (!p.placement) p.placement = 'auto';
    if (!p.customShapes) p.customShapes = [];
    if (!findShape(p, p.shape)) p.shape = 'circle';
    p.bgColor = NG.normColor(p.bgColor);
    p.singleColor = NG.normColor(p.singleColor);
    delete p.method;
    if (p.unite !== undefined) { if (p.unite) p.merge = true; delete p.unite; }
    return p;
  }
  function saveParams() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(params)); } catch (e) { /* voll o. ä. */ }
  }

  function findShape(p, key) {
    if (NG.SHAPES[key]) return NG.SHAPES[key];
    var list = p.customShapes || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === key) return list[i].shape;
    return null;
  }
  function currentShape() { return findShape(params, params.shape) || NG.SHAPES.circle; }

  /* ---------- Illustrator-Verbindung ---------- */
  function evalJSX(code) {
    return new Promise(function (resolve) {
      window.__adobe_cep__.evalScript(code, function (res) {
        if (!res || res === 'EvalScript error.') {
          resolve({ ok: false, error: 'Skriptfehler in Illustrator (' + res + ')' });
          return;
        }
        try { resolve(JSON.parse(res)); } catch (e) { resolve({ ok: false, error: String(res) }); }
      });
    });
  }

  function applyHostSkin() {
    try {
      var env = JSON.parse(window.__adobe_cep__.getHostEnvironment());
      var c = env.appSkinInfo.panelBackgroundColor.color;
      var r = Math.round(c.red), g = Math.round(c.green), b = Math.round(c.blue);
      var st = document.documentElement.style;
      var tone = function (d) { // Grauton relativ zur Bedienfeldfarbe
        return 'rgb(' + [r, g, b].map(function (v) { return Math.max(0, Math.min(255, Math.round(v + d))); }).join(',') + ')';
      };
      var light = (r + g + b) / 3 > 140;
      st.setProperty('--bg', tone(0));
      if (light) {
        st.setProperty('--head', tone(-14)); st.setProperty('--field', '#ffffff'); st.setProperty('--btn', tone(-10));
        st.setProperty('--btn-hover', tone(-20)); st.setProperty('--line', tone(-28)); st.setProperty('--edge', tone(-60));
        st.setProperty('--text', '#1d1d1d'); st.setProperty('--muted', '#555'); st.setProperty('--track', tone(-90));
      } else {
        st.setProperty('--head', tone(-9)); st.setProperty('--field', tone(-28)); st.setProperty('--btn', tone(14));
        st.setProperty('--btn-hover', tone(24)); st.setProperty('--line', tone(-12)); st.setProperty('--edge', tone(30));
        st.setProperty('--text', (r + g + b) / 3 > 70 ? '#f0f0f0' : '#d6d6d6'); st.setProperty('--muted', tone(75));
        st.setProperty('--track', tone(60));
      }
    } catch (e) { /* Standardfarben */ }
  }

  function refreshDocInfo() {
    if (!IN_AI) return Promise.resolve();
    return evalJSX('ngDocInfo()').then(function (res) {
      if (!res.ok) return;
      if (res.data.space !== docSpace) {
        docSpace = res.data.space;
        if (editing) buildEditor();
      }
    });
  }

  /* ---------- Status ---------- */
  function status(msg, kind) {
    var el = $('status');
    el.textContent = msg || '';
    el.className = kind || '';
  }
  function fmt(n) { return n.toLocaleString('de-DE'); }
  function secs(t0) { return ((Date.now() - t0) / 1000).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }

  /* ---------- Farben ---------- */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  // Näherung für die Anzeige, solange Illustrator noch nicht genau umgerechnet hat
  function cmykToRgbNaive(c) {
    var k = c[3] / 100;
    return [255 * (1 - c[0] / 100) * (1 - k), 255 * (1 - c[1] / 100) * (1 - k), 255 * (1 - c[2] / 100) * (1 - k)];
  }
  function rgbToCmykNaive(rgb) {
    var r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
    var k = 1 - Math.max(r, g, b);
    if (k >= 1) return [0, 0, 0, 100];
    return [(1 - r - k) / (1 - k) * 100, (1 - g - k) / (1 - k) * 100, (1 - b - k) / (1 - k) * 100, k * 100].map(Math.round);
  }
  function hexOf(rgb) { return NG.rgbToHex(clamp(rgb[0], 0, 255), clamp(rgb[1], 0, 255), clamp(rgb[2], 0, 255)); }
  function rgbOf(col) { return NG.hexToRgb(col.hex); }

  function cmykName(c) { return 'C=' + Math.round(c[0]) + ' M=' + Math.round(c[1]) + ' Y=' + Math.round(c[2]) + ' K=' + Math.round(c[3]); }
  function rgbName(c) { return 'R=' + Math.round(c[0]) + ' G=' + Math.round(c[1]) + ' B=' + Math.round(c[2]); }

  // Farbe aus Illustrator (ngColorOut) in Panel-Farbe umwandeln
  function fromAI(c) {
    var col = { name: c.name, hex: hexOf(c.rgb), cmyk: c.cmyk || null };
    if (c.spot) { col.spot = c.spot; col.tint = c.tint; }
    if (!col.name) col.name = col.cmyk ? cmykName(col.cmyk) : rgbName(c.rgb);
    return col;
  }

  // Anzeigefarben mit den Farbeinstellungen von Illustrator genau umrechnen
  var refineTimer = null;
  function refineColors(list) {
    if (!IN_AI) return;
    list = list.filter(function (c) { return c && c.cmyk && !c.spot; });
    if (!list.length) return;
    evalJSX('ngConvertColors(' + JSON.stringify(list.map(function (c) { return { cmyk: c.cmyk }; })) + ')').then(function (res) {
      if (!res.ok) return;
      res.data.forEach(function (r, i) { list[i].hex = hexOf(r.rgb); });
      buildSlots(); if (editing) updateEditorDisplay();
      changed();
    });
  }
  function refineSoon(col) {
    clearTimeout(refineTimer);
    refineTimer = setTimeout(function () { refineColors([col]); }, 200);
  }
  function allColors() { return params.palette.concat([params.singleColor, params.bgColor]); }

  function slotColor(slot) {
    if (!slot) return null;
    if (slot.kind === 'palette') return params.palette[slot.index];
    if (slot.kind === 'single') return params.singleColor;
    return params.bgColor;
  }
  function setSlotColor(slot, col) {
    if (slot.kind === 'palette') params.palette[slot.index] = col;
    else if (slot.kind === 'single') params.singleColor = col;
    else params.bgColor = col;
  }
  function sameSlot(a, b) { return a && b && a.kind === b.kind && (a.kind !== 'palette' || a.index === b.index); }

  function makeChip(col, slot) {
    var chip = document.createElement('span');
    chip.className = 'chip' + (col.spot ? ' spot' : '') + (sameSlot(editing, slot) ? ' active' : '');
    chip.style.background = col.hex;
    chip.title = col.name + (col.spot ? ' (Volltonfarbe, ' + col.tint + ' %)' : col.cmyk ? ' (CMYK)' : ' (RGB)');
    chip.addEventListener('click', function () {
      if (suppressClick) return; // war ein Ziehen, kein Klick
      if (sameSlot(editing, slot)) { closeEditor(); return; }
      editing = slot;
      buildSlots();
      buildEditor();
    });
    return chip;
  }

  // Palette immer von dunkel nach hell (unten -> oben im Ebenen-Modus); das gerade bearbeitete Feld bleibt markiert
  /* Palette per Ziehen umsortieren (Maus-Ereignisse, zuverlässiger als HTML-Drag-and-drop in CEP).
     Die Reihenfolge ist die Stapelung im Ebenen-Modus: erste Farbe unten, letzte oben. */
  var drag = null, suppressClick = false;
  function dropIndex(x, y) {
    var items = Array.prototype.slice.call($('palette').children), best = -1, bd = Infinity, after = false;
    items.forEach(function (el, k) {
      if (k === drag.from) return;
      var r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      var d = (x - cx) * (x - cx) + (y - cy) * (y - cy) * 4;
      if (d < bd) { bd = d; best = k; after = x > cx; }
    });
    if (best < 0) return { to: drag.from, el: null, after: false };
    var to = best + (after ? 1 : 0);
    if (to > drag.from) to--;
    return { to: to, el: items[best], after: after };
  }
  function clearDropMarks() {
    Array.prototype.forEach.call($('palette').children, function (el) { el.classList.remove('drop-before', 'drop-after'); });
  }
  document.addEventListener('mousemove', function (e) {
    if (!drag) return;
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.active && dx * dx + dy * dy > 16) { drag.active = true; drag.el.classList.add('dragging'); }
    if (!drag.active) return;
    drag.el.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    clearDropMarks();
    var t = dropIndex(e.clientX, e.clientY);
    if (t.el) t.el.classList.add(t.after ? 'drop-after' : 'drop-before');
  });
  document.addEventListener('mouseup', function (e) {
    if (!drag) return;
    var d = drag;
    if (!d.active) { drag = null; return; }
    suppressClick = true; setTimeout(function () { suppressClick = false; }, 0);
    var to = dropIndex(e.clientX, e.clientY);
    drag = null;
    clearDropMarks();
    d.el.classList.remove('dragging'); d.el.style.transform = '';
    if (to.to === d.from) return;
    var cur = editing && editing.kind === 'palette' ? params.palette[editing.index] : null;
    var col = params.palette.splice(d.from, 1)[0];
    params.palette.splice(to.to, 0, col);
    if (cur) editing.index = params.palette.indexOf(cur);
    buildSlots(); if (editing) buildEditor();
    changed();
  });
  function defaultPalette() {
    return clone(docSpace === 'RGB' ? NG.PALETTE_RGB : NG.PALETTE_CMYK);
  }

  function buildSlots() {
    // Palette
    var box = $('palette');
    box.innerHTML = '';
    params.palette.forEach(function (c, i) {
      var sw = document.createElement('div');
      sw.className = 'swatch';
      sw.title = c.name + ' – ziehen zum Umsortieren';
      sw.addEventListener('mousedown', function (e) {
        if (e.button !== 0 || e.target.classList.contains('del')) return;
        e.preventDefault();
        drag = { from: i, x: e.clientX, y: e.clientY, el: sw, active: false };
      });
      var slot = { kind: 'palette', index: i };
      sw.appendChild(makeChip(c, slot));
      var name = document.createElement('div');
      name.className = 'name'; name.textContent = c.name;
      var del = document.createElement('button');
      del.className = 'del'; del.textContent = '×'; del.title = 'Farbe entfernen';
      del.addEventListener('click', function () {
        if (params.palette.length <= 1) return;
        params.palette.splice(i, 1);
        if (editing && editing.kind === 'palette') closeEditor();
        buildSlots(); changed();
      });
      sw.appendChild(name); sw.appendChild(del);
      box.appendChild(sw);
    });
    // Einzelfarbe und Hintergrund
    [['singleSlot', { kind: 'single' }, params.singleColor], ['bgSlot', { kind: 'bg' }, params.bgColor]].forEach(function (e) {
      var el = $(e[0]);
      el.innerHTML = '';
      el.appendChild(makeChip(e[2], e[1]));
      var n = document.createElement('span');
      n.className = 'name'; n.textContent = e[2].name;
      el.appendChild(n);
    });
  }

  /* Regler wie im Farbe-Bedienfeld von Illustrator */
  var CH = {
    CMYK: [['C', 100, '%'], ['M', 100, '%'], ['Y', 100, '%'], ['K', 100, '%']],
    RGB: [['R', 255, ''], ['G', 255, ''], ['B', 255, '']],
    SPOT: [['T', 100, '%']]
  };

  function editorModel(col) { return col.spot ? 'SPOT' : docSpace; }

  function editorValues(col, model) {
    if (model === 'SPOT') return [col.tint === undefined ? 100 : col.tint];
    if (model === 'CMYK') return col.cmyk ? col.cmyk.slice() : rgbToCmykNaive(rgbOf(col));
    return rgbOf(col);
  }

  function previewRgb(model, v, col) {
    if (model === 'CMYK') return cmykToRgbNaive(v);
    if (model === 'RGB') return v;
    var base = col.cmyk ? cmykToRgbNaive(col.cmyk) : rgbOf(col);
    var t = v[0] / 100;
    return base.map(function (x) { return 255 - (255 - x) * t; });
  }

  function buildEditor() {
    var col = slotColor(editing);
    if (!col) { closeEditor(); return; }
    var ed = $('colorEditor');
    ed.hidden = false;
    var model = editorModel(col);
    var vals = editorValues(col, model);
    var box = $('edSliders');
    box.innerHTML = '';
    var inputs = [];
    CH[model].forEach(function (ch, i) {
      var row = document.createElement('div');
      row.className = 'chan';
      row.innerHTML = '<b>' + (model === 'SPOT' ? 'T' : ch[0]) + '</b>';
      var r = document.createElement('input');
      r.type = 'range'; r.min = 0; r.max = ch[1]; r.step = model === 'RGB' ? 1 : 0.5; r.value = vals[i];
      var n = document.createElement('input');
      n.type = 'number'; n.className = 'val'; n.min = 0; n.max = ch[1]; n.step = 1;
      n.value = Math.round(vals[i] * 10) / 10;
      var u = document.createElement('span'); u.className = 'unit'; u.textContent = ch[2];
      row.appendChild(r); row.appendChild(n); row.appendChild(u);
      box.appendChild(row);
      inputs.push({ r: r, n: n, max: ch[1] });
      r.addEventListener('input', function () { n.value = Math.round(r.value * 10) / 10; apply(); });
      n.addEventListener('change', function () { r.value = clamp(+n.value || 0, 0, ch[1]); n.value = r.value; apply(); });
    });

    function current() { return inputs.map(function (x) { return +x.r.value; }); }

    function paintTracks() {
      var v = current();
      inputs.forEach(function (x, i) {
        var a = v.slice(), b = v.slice();
        a[i] = 0; b[i] = x.max;
        x.r.style.background = 'linear-gradient(to right,' + hexOf(previewRgb(model, a, col)) + ',' + hexOf(previewRgb(model, b, col)) + ')';
      });
    }

    function apply() {
      var v = current();
      var c = slotColor(editing);
      var nc;
      if (model === 'SPOT') {
        nc = Object.assign({}, c, { tint: v[0] });
        nc.hex = hexOf(previewRgb(model, v, c));
        nc.name = c.spot + (v[0] < 100 ? ' ' + Math.round(v[0]) + ' %' : '');
      } else if (model === 'CMYK') {
        nc = { name: cmykName(v), cmyk: v.map(function (x) { return Math.round(x * 10) / 10; }), hex: hexOf(cmykToRgbNaive(v)) };
      } else {
        nc = { name: rgbName(v), cmyk: null, hex: hexOf(v) };
      }
      setSlotColor(editing, nc);
      paintTracks();
      updateEditorDisplay();
      buildSlots();
      if (model === 'CMYK') refineSoon(nc);
      changed();
    }

    paintTracks();
    $('edModel').textContent = model === 'SPOT' ? 'Volltonfarbe – Tonwert' : model + (IN_AI ? ' (wie Dokument)' : '');
    updateEditorDisplay();
    if (!IN_AI) {
      $('edSpot').checked = !!col.spot;
      $('edSpotName').value = col.spot || '';
    }
  }

  function updateEditorDisplay() {
    var col = slotColor(editing);
    if (!col) return;
    if (!IN_AI && document.activeElement !== $('edHex')) $('edHex').value = col.hex;
    $('edSwatch').style.background = col.hex;
    $('edSwatch').className = 'chip' + (col.spot ? ' spot' : '');
    $('edName').textContent = (editing.kind === 'bg' ? 'Hintergrund: ' : editing.kind === 'single' ? 'Farbe: ' : '') + col.name;
  }

  function closeEditor() {
    editing = null;
    $('colorEditor').hidden = true;
    buildSlots();
  }

  function importColors() {
    evalJSX('ngGetIllustratorColors()').then(function (res) {
      if (!res.ok) { status(res.error, 'error'); return; }
      var d = res.data, list = d.swatches.length ? d.swatches : (d.fill ? [d.fill] : []);
      if (!list.length) {
        status('Keine Farbe gefunden. Im Farbfelder-Bedienfeld Farben auswählen oder im Farbe-Bedienfeld eine Flächenfarbe einstellen.', 'error');
        return;
      }
      list.forEach(function (c) { params.palette.push(fromAI(c)); });
      buildSlots(); changed();
      status(list.length + (list.length === 1 ? ' Farbe' : ' Farben') + ' übernommen' +
        (d.swatches.length ? ' (Farbfelder)' : ' (aktuelle Flächenfarbe)') +
        (d.skipped ? ', ' + d.skipped + ' Verläufe/Muster übersprungen' : '') + '.', 'ok');
    });
  }

  function editorFromAI() {
    evalJSX('ngGetIllustratorColors()').then(function (res) {
      if (!res.ok) { status(res.error, 'error'); return; }
      var c = res.data.swatches[0] || res.data.fill;
      if (!c) { status('Keine Farbe in Illustrator ausgewählt.', 'error'); return; }
      setSlotColor(editing, fromAI(c));
      buildSlots(); buildEditor(); changed();
    });
  }

  /* ---------- Browser: Farbe per Hex, Volltonfarbe, Farbfelder aus Datei ---------- */
  function setupWebEditor() {
    $('edHex').addEventListener('change', function () {
      var v = this.value.trim().replace(/^#?/, '#');
      if (/^#[0-9a-f]{3}$/i.test(v)) v = '#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
      var c = slotColor(editing);
      if (!c || !/^#[0-9a-f]{6}$/i.test(v)) { if (c) this.value = c.hex; return; }
      v = v.toLowerCase();
      var rgb = NG.hexToRgb(v), nc;
      if (c.spot) nc = Object.assign({}, c, { hex: v, cmyk: rgbToCmykNaive(rgb), tint: 100, name: c.spot });
      else if (docSpace === 'CMYK') { var cm = rgbToCmykNaive(rgb); nc = { name: cmykName(cm), cmyk: cm, hex: hexOf(cmykToRgbNaive(cm)) }; }
      else nc = { name: rgbName(rgb), cmyk: null, hex: v };
      setSlotColor(editing, nc);
      buildSlots(); buildEditor(); changed();
    });
    function applySpot() {
      var c = slotColor(editing);
      if (!c) return;
      var on = $('edSpot').checked, name = $('edSpotName').value.trim();
      var nc;
      if (on) {
        if (!name) name = c.spot || 'Volltonfarbe ' + (params.palette.filter(function (x) { return x.spot; }).length + 1);
        var base = c.cmyk || rgbToCmykNaive(rgbOf(c));
        nc = { name: name, spot: name, tint: c.spot ? c.tint : 100, cmyk: base, hex: c.spot ? c.hex : hexOf(cmykToRgbNaive(base)) };
        if (!c.spot) nc.hex = hexOf(cmykToRgbNaive(base));
      } else {
        var cm2 = c.cmyk || rgbToCmykNaive(rgbOf(c));
        var full = c.spot && c.tint < 100 ? cm2.map(function (x) { return Math.round(x * c.tint) / 100; }) : cm2;
        nc = docSpace === 'RGB' ? { name: rgbName(rgbOf(c)), cmyk: null, hex: c.hex } : { name: cmykName(full), cmyk: full, hex: hexOf(cmykToRgbNaive(full)) };
      }
      setSlotColor(editing, nc);
      buildSlots(); buildEditor(); changed();
    }
    $('edSpot').addEventListener('change', applySpot);
    $('edSpotName').addEventListener('change', function () { if ($('edSpot').checked || this.value.trim()) { $('edSpot').checked = true; applySpot(); } });
    $('edSpotName').addEventListener('keydown', function (e) { if (e.key === 'Enter') this.blur(); });

    $('colorFile').addEventListener('change', function () {
      var file = this.files[0];
      this.value = '';
      if (!file) return;
      var isAse = /\.ase$/i.test(file.name);
      var r = new FileReader();
      r.onload = function () {
        try {
          var list = isAse ? WEB.parseASE(r.result) : WEB.colorsFromSVG(String(r.result));
          addImportedColors(list, file.name);
        } catch (e) { status(e.message, 'error'); }
      };
      if (isAse) r.readAsArrayBuffer(file); else r.readAsText(file);
    });
  }

  function addImportedColors(list, from) {
    if (!list.length) { status('Keine Farben gefunden in ' + from + '.', 'error'); return; }
    list.forEach(function (c) { params.palette.push(c); });
    buildSlots(); changed();
    var spots = list.filter(function (c) { return c.spot; }).length;
    status(list.length + (list.length === 1 ? ' Farbe' : ' Farben') + ' übernommen aus ' + from +
      (spots ? ' (' + spots + ' Volltonfarben)' : '') + '.', 'ok');
  }

  /* ---------- Bedienelemente ---------- */
  function slider(container, key, label, min, max, step, opts) {
    opts = opts || {};
    var row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = '<label>' + label + '</label>';
    var range = document.createElement('input');
    range.type = 'range'; range.min = min; range.max = max; range.step = step;
    var num = document.createElement('input');
    var hi = opts.numMax || max;
    num.type = 'number'; num.className = 'val'; num.min = min; num.max = hi; num.step = step;
    // Werte immer auf den erlaubten Bereich begrenzen (auch alte, gespeicherte Tippfehler wie 200150)
    function clamp(v) { return Math.max(min, Math.min(hi, v)); }
    var start = parseFloat(params[key]);
    params[key] = isNaN(start) ? clamp(NG.DEFAULTS[key] !== undefined ? NG.DEFAULTS[key] : min) : clamp(start);
    range.value = params[key]; num.value = params[key];
    var typeTimer = null;
    function update(v, delay) {
      v = parseFloat(v);
      if (isNaN(v)) { num.value = params[key]; return; }
      v = clamp(v);
      params[key] = v;
      range.value = v;
      if (document.activeElement !== num || delay === undefined) num.value = v;
      if (delay) changedSoon(delay); else changed();
    }
    // Ziehen: erst rechnen, wenn der Regler kurz stillsteht; Tippen: erst nach einer Tipp-Pause
    range.addEventListener('input', function () { num.value = range.value; update(range.value, 90); });
    range.addEventListener('change', function () { update(range.value); });
    num.addEventListener('input', function () {
      clearTimeout(typeTimer);
      var v = parseFloat(num.value);
      if (isNaN(v) || v < min || v > hi) return; // unfertige Eingabe abwarten
      typeTimer = setTimeout(function () { update(num.value, 0); }, 600);
    });
    num.addEventListener('change', function () { clearTimeout(typeTimer); update(num.value); });
    num.addEventListener('keydown', function (e) { if (e.key === 'Enter') num.blur(); });
    row.appendChild(range); row.appendChild(num);
    if (opts.id) row.id = opts.id;
    container.appendChild(row);
    return row;
  }

  function select(container, key, label, options, opts) {
    opts = opts || {};
    var row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = '<label>' + label + '</label>';
    var sel = document.createElement('select');
    options.forEach(function (o) {
      var op = document.createElement('option');
      op.value = o[0]; op.textContent = o[1];
      sel.appendChild(op);
    });
    sel.value = params[key];
    sel.addEventListener('change', function () {
      params[key] = sel.value;
      if (opts.onChange) opts.onChange(sel.value);
      changed();
    });
    row.appendChild(sel);
    if (opts.id) row.id = opts.id;
    container.appendChild(row);
    return row;
  }

  function checkbox(container, key, label, opts) {
    opts = opts || {};
    var row = document.createElement('div');
    row.className = 'row';
    var lab = document.createElement('label');
    lab.className = 'check';
    var cb = document.createElement('input');
    cb.type = 'checkbox'; cb.checked = !!params[key];
    cb.addEventListener('change', function () { params[key] = cb.checked; changed(); });
    lab.appendChild(cb);
    lab.appendChild(document.createTextNode(' ' + label));
    if (opts.title) lab.title = opts.title;
    row.appendChild(lab);
    if (opts.id) row.id = opts.id;
    container.appendChild(row);
    return row;
  }

  var CONTROL_BOXES = ['patternControls', 'gridControls', 'sizeControls', 'adjustControls', 'colorControls', 'outputControls'];

  // Regler aus den aktuellen Werten aufbauen (auch nach „Zurücksetzen“)
  function buildParamControls() {
    CONTROL_BOXES.forEach(function (id) { $(id).innerHTML = ''; });
    var pc = $('patternControls');
    select(pc, 'pattern', 'Muster', [
      ['dots', 'Punktraster'],
      ['organic', 'Organisch (Labyrinth)'],
      ['lines', 'Linienraster'],
      ['stripes', 'Streifen']
    ]);
    slider(pc, 'orgScale', 'Strukturen', 4, 120, 1, { id: 'rowOrgScale' });
    slider(pc, 'orgDensity', 'Dichte', -100, 100, 1, { id: 'rowOrgDensity' });
    slider(pc, 'orgInfluence', 'Bildeinfluss %', 0, 100, 1, { id: 'rowOrgInfl' });
    slider(pc, 'orgSeed', 'Variante', 1, 999, 1, { id: 'rowOrgSeed' });
    select(pc, 'orgStyle', 'Darstellung', [
      ['fill', 'Flächen'],
      ['outline', 'Konturlinien'],
      ['lines', 'Linien, gleiche Stärke']
    ], { id: 'rowOrgStyle' });
    slider(pc, 'strokeWidth', 'Linienstärke pt', 0.1, 20, 0.1, { id: 'rowStroke', numMax: 200 });
    slider(pc, 'lineCount', 'Linien', 4, 300, 1, { id: 'rowLineCount', numMax: 600 });
    slider(pc, 'lineAngle', 'Winkel °', 0, 180, 1, { id: 'rowLineAngle' });
    slider(pc, 'stripeCount', 'Streifen', 2, 200, 1, { id: 'rowStCount', numMax: 400 });
    slider(pc, 'stripeAngle', 'Winkel °', 0, 180, 1, { id: 'rowStAngle' });
    slider(pc, 'stripeIrregular', 'Unregelmäßig %', 0, 100, 1, { id: 'rowStIrr' });
    slider(pc, 'stripeSkew', 'Breitenverlauf', -100, 100, 1, { id: 'rowStSkew' });
    slider(pc, 'stripeWave', 'Schwung %', 0, 100, 1, { id: 'rowStWave' });
    slider(pc, 'stripeWaveLen', 'Bögen', 0.2, 6, 0.1, { id: 'rowStWaveLen' });
    slider(pc, 'stripeGap', 'Lücke %', 0, 90, 1, { id: 'rowStGap' });
    slider(pc, 'stripeShade', 'Schattenkante %', 0, 90, 1, { id: 'rowStShade' });
    select(pc, 'stripeColors', 'Farben', [
      ['blend', 'Verlauf durch die Palette'],
      ['cycle', 'Palette der Reihe nach'],
      ['random', 'Palette zufällig'],
      ['image', 'Aus dem Bild']
    ], { id: 'rowStColors' });
    slider(pc, 'stripeSeed', 'Variante', 1, 999, 1, { id: 'rowStSeed' });
    checkbox(pc, 'stripeClip', 'Am Rahmen beschneiden', { id: 'rowStClip', title: 'Aus: Die Streifen laufen über den Rahmen hinaus, mit unterschiedlich langen Enden' });
    slider(pc, 'stripeOverhang', 'Überstand %', 0, 50, 1, { id: 'rowStOver' });

    select($('gridControls'), 'gridType', 'Raster', [
      ['square', '90° – quadratisch'],
      ['hex', '120° – Dreiecksraster']
    ]);
    slider($('gridControls'), 'cols', 'Spalten', 4, 200, 1, { numMax: 400 });

    select($('sizeControls'), 'sizeMode', 'Größe nach', [
      ['ink', 'Farbintensität (weiß = klein)'],
      ['dark', 'Dunkelheit (dunkel = groß)'],
      ['light', 'Helligkeit (hell = groß)'],
      ['equal', 'Alle gleich groß']
    ], { id: 'rowSizeMode' });
    slider($('sizeControls'), 'minSize', 'Min. %', 0, 300, 1, { id: 'rowMin' });
    slider($('sizeControls'), 'maxSize', 'Max. %', 1, 300, 1, { id: 'rowMax' });
    slider($('sizeControls'), 'steps', 'Stufen', 0, 100, 1, { id: 'rowSteps' });
    slider($('sizeControls'), 'threshold', 'Schwelle %', 0, 100, 1, { id: 'rowThr' });

    slider($('adjustControls'), 'brightness', 'Helligkeit', -100, 100, 1);
    slider($('adjustControls'), 'contrast', 'Kontrast', -100, 100, 1);
    slider($('adjustControls'), 'gamma', 'Gamma', 0.2, 3, 0.05);

    if (!IN_AI) {
      var srow = document.createElement('div');
      srow.className = 'row';
      srow.innerHTML = '<label title="Wie der Farbmodus des Illustrator-Dokuments: bestimmt, ob neue Farben als CMYK oder RGB angelegt werden">Farbraum</label>';
      var ssel = document.createElement('select');
      [['CMYK', 'CMYK (Druck)'], ['RGB', 'RGB (Bildschirm)']].forEach(function (o) {
        var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; ssel.appendChild(op);
      });
      ssel.value = docSpace;
      ssel.addEventListener('change', function () {
        docSpace = ssel.value;
        try { localStorage.setItem(SPACE_KEY, docSpace); } catch (e) {}
        if (editing) buildEditor();
        status('Farbraum ' + docSpace + '. Neue Farben werden als ' + docSpace + ' angelegt; „Palette zurücksetzen“ lädt die passenden Standardfarben.');
      });
      srow.appendChild(ssel);
      $('colorControls').appendChild(srow);
    }
    select($('colorControls'), 'colorMode', 'Farbmodus', [
      ['nearest', 'Palette – nächste Farbe'],
      ['tone', 'Palette – nach Helligkeit'],
      ['random', 'Palette – zufällig'],
      ['layers', 'Palette – Ebenen übereinander'],
      ['image', 'Originalfarben des Bildes'],
      ['single', 'Eine Farbe']
    ], { id: 'rowColorMode' });
    checkbox($('colorControls'), 'whiteEmpty', 'Weiße Bereiche leer lassen', { id: 'rowWhite' });
    slider($('colorControls'), 'seed', 'Zufallswert', 1, 9999, 1, { id: 'rowSeed' });
    slider($('colorControls'), 'layerShiftX', 'Versatz X %', -100, 100, 1, { id: 'rowShiftX' });
    slider($('colorControls'), 'layerShiftY', 'Versatz Y %', -100, 100, 1, { id: 'rowShiftY' });
    slider($('colorControls'), 'layerSep', 'Farbtrennung', 0, 100, 1, { id: 'rowSep' });

    if (!IN_AI) slider($('outputControls'), 'width', 'Breite (pt)', 50, 3000, 1, { numMax: 20000 });
    checkbox($('outputControls'), 'groupByColor', 'Nach Farben gruppieren', {
      id: 'rowGroup',
      title: 'An: eine Gruppe pro Farbe (leicht umzufärben). Aus: Formen liegen in Rasterreihenfolge übereinander, wichtig bei überlappenden Punkten.'
    });
    checkbox($('outputControls'), 'merge', 'Überlappende Punkte zu einer Fläche verschmelzen', {
      id: 'rowMerge',
      title: 'Pro Farbe entsteht ein einziger zusammengesetzter Pfad statt vieler Punkte. Punkte bleiben exakte Kreise, auch die Lücken dazwischen bestehen aus exakten Kreisbögen.'
    });
    if (IN_AI) {
      select($('outputControls'), 'placement', 'Platzierung', [
        ['auto', 'Über dem Bild (sonst Zeichenfläche)'],
        ['selection', 'Über der aktuellen Auswahl'],
        ['artboard', 'In Zeichenfläche einpassen']
      ], { onChange: function () { live.target = undefined; } });
    }
    $('background').checked = !!params.background;
  }

  // Alle Einstellungen auf Standard; eigene Formen bleiben erhalten
  function resetAll() {
    var btn = $('btnResetAll');
    if (!btn.dataset.armed) {
      btn.dataset.armed = '1';
      btn.textContent = 'Wirklich zurücksetzen?';
      btn.classList.add('warn');
      setTimeout(function () {
        delete btn.dataset.armed; btn.textContent = 'Alles zurücksetzen'; btn.classList.remove('warn');
      }, 3000);
      return;
    }
    delete btn.dataset.armed; btn.textContent = 'Alles zurücksetzen'; btn.classList.remove('warn');
    var keep = params.customShapes || [];
    params = clone(NG.DEFAULTS);
    params.customShapes = keep;
    params.palette = defaultPalette();
    params.placement = 'auto';
    params.bgColor = NG.normColor(params.bgColor);
    params.singleColor = NG.normColor(params.singleColor);
    closeEditor();
    buildParamControls();
    buildShapeButtons();
    buildSlots();
    refineColors(allColors());
    if (IN_AI) live.target = undefined;
    changed();
    status('Alle Einstellungen auf Standardwerte zurückgesetzt.');
  }

  function buildControls() {
    buildParamControls();
    $('btnResetAll').addEventListener('click', resetAll);
    $('background').addEventListener('change', function () { params.background = this.checked; changed(); });

    $('btnAddColor').addEventListener('click', function () {
      var col = docSpace === 'RGB'
        ? { name: rgbName([255, 0, 0]), hex: '#ff0000', cmyk: null }
        : { name: cmykName([0, 100, 100, 0]), hex: hexOf(cmykToRgbNaive([0, 100, 100, 0])), cmyk: [0, 100, 100, 0] };
      params.palette.push(col);
      editing = { kind: 'palette', index: params.palette.length - 1 };
      buildSlots(); buildEditor(); refineColors([col]); changed();
    });
    $('btnResetPalette').addEventListener('click', function () {
      params.palette = defaultPalette();
      closeEditor(); refineColors(params.palette); changed();
    });
    $('btnEdClose').addEventListener('click', closeEditor);
    if (IN_AI) {
      $('btnImportColors').addEventListener('click', importColors);
      $('btnEdFromAI').addEventListener('click', editorFromAI);
    } else setupWebEditor();
    buildSlots();

    // Bereiche ein-/ausklappen, Zustand merken
    var ui = {};
    try { ui = JSON.parse(localStorage.getItem(UI_KEY) || '{}') || {}; } catch (e) { ui = {}; }
    Array.prototype.forEach.call(document.querySelectorAll('section.collapsible'), function (sec) {
      var key = sec.getAttribute('data-key');
      if (key && ui[key] !== undefined) sec.classList.toggle('collapsed', !!ui[key]);
      sec.querySelector('h2').addEventListener('click', function () {
        sec.classList.toggle('collapsed');
        ui[key] = sec.classList.contains('collapsed');
        try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch (e) {}
        if (key === 'preview' && !ui[key]) changed(); // beim Aufklappen neu zeichnen
      });
    });
  }

  function unitPath(shape) {
    return new Path2D(NG.shapeToSvgPath(shape, 0, 0, 1000));
  }

  function shapeIcon(shape) {
    var cv = document.createElement('canvas');
    var dpr = window.devicePixelRatio || 1;
    cv.width = 26 * dpr; cv.height = 26 * dpr;
    var ctx = cv.getContext('2d');
    var s = 20 * dpr / 1000;
    ctx.setTransform(s, 0, 0, s, 13 * dpr, 13 * dpr);
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--text') || '#ddd';
    ctx.fill(unitPath(shape), shape.subpaths.length > 1 ? 'evenodd' : 'nonzero');
    return cv;
  }

  function buildShapeButtons() {
    var box = $('shapeButtons');
    box.innerHTML = '';
    var entries = BUILTIN.map(function (k) { return { key: k, shape: NG.SHAPES[k], title: NG.SHAPE_NAMES[k], custom: false }; });
    params.customShapes.forEach(function (c, i) {
      entries.push({ key: c.id, shape: c.shape, title: 'Eigene Form ' + (i + 1), custom: true });
    });
    entries.forEach(function (e) {
      var wrap = document.createElement('div');
      wrap.className = 'shape' + (e.custom ? ' custom' : '');
      var btn = document.createElement('button');
      btn.title = e.title;
      if (params.shape === e.key) btn.className = 'active';
      btn.appendChild(shapeIcon(e.shape));
      btn.addEventListener('click', function () {
        params.shape = e.key;
        buildShapeButtons();
        changed();
      });
      wrap.appendChild(btn);
      if (e.custom) {
        var del = document.createElement('button');
        del.className = 'del'; del.textContent = '×'; del.title = 'Eigene Form löschen';
        del.addEventListener('click', function (ev) {
          ev.stopPropagation();
          params.customShapes = params.customShapes.filter(function (c) { return c.id !== e.key; });
          if (params.shape === e.key) params.shape = 'circle';
          buildShapeButtons();
          changed();
        });
        wrap.appendChild(del);
      }
      box.appendChild(wrap);
    });
  }

  function show(id, on) { $(id).style.display = on ? '' : 'none'; }

  function updateVisibility() {
    var pat = params.pattern || 'dots', dots = pat === 'dots', org = pat === 'organic', lin = pat === 'lines', str = pat === 'stripes';
    ['rowOrgScale', 'rowOrgDensity', 'rowOrgInfl', 'rowOrgSeed', 'rowOrgStyle'].forEach(function (id) { show(id, org); });
    show('rowStroke', org && (params.orgStyle === 'outline' || params.orgStyle === 'lines'));
    show('rowLineCount', lin); show('rowLineAngle', lin);
    ['rowStCount', 'rowStAngle', 'rowStIrr', 'rowStSkew', 'rowStWave', 'rowStWaveLen', 'rowStGap', 'rowStShade', 'rowStColors', 'rowStSeed', 'rowStClip']
      .forEach(function (id) { show(id, str); });
    show('rowStOver', str && params.stripeClip === false);
    show('secForm', dots); show('secGrid', dots);
    // organisch und Linien: eine Farbe; Streifen: Palette (oder Bildfarben)
    var cm = dots ? params.colorMode : str ? (params.stripeColors === 'image' ? 'image' : 'random') : 'single';
    var usesPalette = cm === 'nearest' || cm === 'tone' || cm === 'random' || cm === 'layers';
    $('paletteBox').style.display = usesPalette ? '' : 'none';
    $('singleColorRow').style.display = cm === 'single' ? '' : 'none';
    $('rowWhite').style.display = cm === 'nearest' ? '' : 'none';
    $('rowSeed').style.display = cm === 'random' && dots ? '' : 'none';
    ['rowShiftX', 'rowShiftY', 'rowSep'].forEach(function (id) { $(id).style.display = cm === 'layers' ? '' : 'none'; });
    $('rowSizeMode').style.display = cm === 'layers' ? 'none' : '';
    if (editing && ((editing.kind === 'palette' && !usesPalette) || (editing.kind === 'single' && cm !== 'single'))) closeEditor();
    var eq = params.sizeMode === 'equal' && cm !== 'layers';
    ['rowMin', 'rowSteps', 'rowThr'].forEach(function (id) { $(id).style.display = eq ? 'none' : ''; });
    show('rowColorMode', dots);
    if (org) { show('rowMin', false); show('rowMax', false); } else show('rowMax', !str); // Streifen: volle Breite bei vollem Ton
    // Verschmelzen braucht wenige Farben; bei Originalfarben gibt es zu viele
    var many = cm === 'image' || !dots;
    $('rowGroup').style.display = many ? 'none' : '';
    $('rowMerge').style.display = many ? 'none' : '';
    var gcb = $('rowGroup').querySelector('input');
    gcb.disabled = !!params.merge;
    gcb.checked = params.merge ? true : !!params.groupByColor;
    if (IN_AI) {
      $('btnDraw').textContent = live.on ? 'Live-Ergebnis behalten' : (bound && !bound.live ? 'Raster aktualisieren' : 'In Illustrator zeichnen');
      $('btnDraw').title = bound && !bound.live && !live.on ? 'Ersetzt das ausgewählte NIOgrid-Raster mit den aktuellen Einstellungen' : '';
      $('btnLiveDiscard').style.display = live.on ? '' : 'none';
    }
  }

  function effectiveParams() {
    var p = Object.assign({}, params);
    if (p.merge && p.colorMode !== 'image') p.groupByColor = true;
    return p;
  }

  /* ---------- Bild laden ---------- */
  function loadImageFromURL(url, info) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('Das Bild konnte nicht gelesen werden. Unterstützt: JPG, PNG, GIF, WebP, BMP.')); };
      img.src = url;
    }).then(function (img) {
      imageInfo = info;
      if (info.source !== 'raster') bound = null; // neues Bild: kein Raster mehr zugeordnet
      work = makeWorkImage(img);
      live.target = undefined;
      $('dropHint').style.display = 'none';
      status('Geladen: ' + info.name + ' (' + img.naturalWidth + ' × ' + img.naturalHeight + ' px)');
      changed();
      if (!IN_AI && !info.restored) rememberImage(true);
      return true;
    }).catch(function (e) { status(e.message, 'error'); return false; });
  }

  function loadFile(file) {
    if (!file) return;
    if (!IN_AI && /\.(niogrid|json)$/i.test(file.name)) { openProject(file); return; }
    var reader = new FileReader();
    if (!IN_AI && (/\.svg$/i.test(file.name) || file.type === 'image/svg+xml')) {
      reader.onload = function () { loadSvgText(String(reader.result), file.name); };
      reader.readAsText(file);
      return;
    }
    reader.onload = function () { loadImageFromURL(reader.result, { name: file.name, source: 'file' }); };
    reader.readAsDataURL(file);
  }

  function makeWorkImage(img) {
    var maxW = 1600;
    var w = img.naturalWidth, h = img.naturalHeight;
    var sc = Math.min(1, maxW / w, maxW / h);
    var tw = Math.max(1, Math.round(w * sc)), th = Math.max(1, Math.round(h * sc));
    var cv = document.createElement('canvas');
    cv.width = tw; cv.height = th;
    var ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, tw, th);
    var d = ctx.getImageData(0, 0, tw, th);
    return { width: tw, height: th, data: d.data };
  }

  var MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };

  function imageFromSelection() {
    status('Lese Auswahl aus Illustrator…');
    evalJSX('ngGetSelectedImage()').then(function (res) {
      if (!res.ok) { status(res.error, 'error'); return; }
      var d = res.data;
      var ext = d.path.split('.').pop().toLowerCase();
      var r = window.cep.fs.readFile(d.path, window.cep.encoding.Base64);
      if (d.temp) window.cep.fs.deleteFile(d.path);
      if (r.err) { status('Bild konnte nicht gelesen werden (Fehler ' + r.err + ').', 'error'); return; }
      loadImageFromURL('data:' + (MIME[ext] || 'image/png') + ';base64,' + r.data, {
        name: d.name, source: 'selection', bounds: d.bounds
      });
    });
  }

  function shapeFromSelection() {
    evalJSX('ngGetSelectedShape()').then(function (res) {
      if (!res.ok) { status(res.error, 'error'); return; }
      var id = 'custom-' + Date.now().toString(36);
      params.customShapes.push({ id: id, shape: res.data });
      params.shape = id;
      buildShapeButtons();
      status('Eigene Form übernommen. Zum Löschen über die Form fahren und × klicken.', 'ok');
      changed();
    });
  }

  /* ---------- Vorschau ---------- */
  var pending = false, soonTimer = null;
  // Änderung mit Verzögerung: Werte sofort merken, die teure Neuberechnung erst nach einer Pause
  function changedSoon(ms) {
    saveParams();
    clearTimeout(soonTimer);
    soonTimer = setTimeout(changed, ms);
  }
  function changed() {
    clearTimeout(soonTimer);
    saveParams();
    updateVisibility();
    if (pending) return;
    pending = true;
    requestAnimationFrame(function () { pending = false; render(); scheduleLive(); });
  }

  function showInfo(grid, p, t0) {
    var colors = grid.colors;
    var ms = Math.round(performance.now() - t0);
    var size = IN_AI ? '' : ' · ' + fmt(Math.round(grid.W)) + ' × ' + fmt(Math.round(grid.H)) + ' pt (' +
      fmt(Math.round(grid.W / 72 * 25.4)) + ' × ' + fmt(Math.round(grid.H / 72 * 25.4)) + ' mm)';
    if (grid.kind === 'paths') {
      $('info').textContent = (p.pattern === 'lines' ? fmt(grid.rows) + ' Linien · ' + fmt(grid.shapes) + ' Abschnitte'
        : p.pattern === 'stripes' ? fmt(grid.shapes) + ' Streifenstücke · ' + fmt(grid.colors.length) + ' Farben'
        : fmt(grid.shapes) + (grid.center ? ' Linien' : grid.stroke > 0 ? ' Konturen' : ' Formen')) + size + ' · ' + ms + ' ms';
      return;
    }
    $('info').textContent = grid.cols + ' × ' + grid.rows + ' Zellen · ' + fmt(grid.cells.length) + ' Formen' +
      (NG.useField(grid, p) ? ' → verschmolzen' : '') +
      (p.colorMode === 'image' ? ' · ' + fmt(colors.length) + ' Farben' : '') + size + ' · ' + ms + ' ms';
  }

  function render() {
    var cv = $('preview');
    if (!work) { cv.width = 0; cv.height = 0; lastGrid = null; return; }
    var t0 = performance.now();
    var p = effectiveParams();
    var grid = NG.buildPattern(work, p);
    lastGrid = grid;
    if ($('secPreview').classList.contains('collapsed')) { // Vorschau eingeklappt: nur rechnen
      showInfo(grid, p, t0);
      return;
    }

    var wrap = $('previewWrap');
    var maxW = wrap.clientWidth, maxH = Math.max(120, Math.min(360, window.innerHeight * 0.32));
    if (!IN_AI) { // Browser: Vorschau so groß wie der Platz erlaubt
      maxH = Math.max(200, window.innerWidth >= 900 ? wrap.clientHeight - 16 : window.innerHeight * 0.55);
      maxW = Math.max(100, maxW - 16);
    }
    var o = grid.over || 0; // Überstand: in der Vorschau sichtbar, der Rahmen gestrichelt
    var sc = Math.min(maxW / (grid.W + 2 * o), maxH / (grid.H + 2 * o));
    var cw = (grid.W + 2 * o) * sc, ch = (grid.H + 2 * o) * sc;
    var dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
    cv.style.width = Math.round(cw) + 'px'; cv.style.height = Math.round(ch) + 'px';

    var ctx = cv.getContext('2d');
    paint(ctx, grid, p, sc * dpr, cv.width, cv.height, o * sc * dpr);
    if (o > 0) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.lineWidth = Math.max(1, dpr); ctx.setLineDash([4 * dpr, 3 * dpr]);
      var r = [o * sc * dpr, o * sc * dpr, grid.W * sc * dpr, grid.H * sc * dpr];
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.strokeRect(r[0], r[1], r[2], r[3]);
      ctx.lineDashOffset = 3.5 * dpr; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeRect(r[0], r[1], r[2], r[3]);
      ctx.setLineDash([]); ctx.lineDashOffset = 0;
    }
    showInfo(grid, p, t0);
  }

  // Raster auf eine Zeichenfläche malen; k = Pixel pro pt, off = Versatz in Pixeln (Überstand)
  function paint(ctx, grid, p, k, w, h, off) {
    off = off || 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (p.background) { // ohne Hintergrund: transparent (Schachbrett), wie später in Illustrator
      ctx.fillStyle = p.bgColor.hex;
      ctx.fillRect(0, 0, w, h);
    }

    if (grid.kind === 'paths') { // organisch / Linien / Streifen: fertige Pfade
      ctx.setTransform(k, 0, 0, k, off, off);
      grid.paths.forEach(function (pa) {
        var path = new Path2D(pa.d), col = grid.colors[pa.ci].hex;
        if (grid.stroke > 0) {
          ctx.strokeStyle = col; ctx.lineWidth = grid.stroke; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          ctx.stroke(path);
        } else { ctx.fillStyle = col; ctx.fill(path, pa.rule); }
      });
      return;
    }

    var shape = currentShape();
    var up = unitPath(shape);
    var rule = shape.subpaths.length > 1 ? 'evenodd' : 'nonzero';
    var cells = NG.orderedCells(grid, p), colors = grid.colors;
    var lastCi = -1;
    if (NG.useField(grid, p)) { // verschmolzene Flächen
      ctx.setTransform(k, 0, 0, k, 0, 0);
      NG.mergedPaths(grid).forEach(function (d, ci) {
        if (!d) return;
        ctx.fillStyle = colors[ci].hex;
        ctx.fill(new Path2D(d), 'nonzero');
      });
      cells = [];
    }
    for (var i = 0; i < cells.length; i++) {
      var c = cells[i];
      if (c.ci !== lastCi) { ctx.fillStyle = colors[c.ci].hex; lastCi = c.ci; }
      var s = c.s * k / 1000;
      ctx.setTransform(s, 0, 0, s, c.x * k, c.y * k);
      ctx.fill(up, rule);
    }
  }

  /* ---------- Ausgabe ---------- */
  function svgString(withFrame) {
    var p = Object.assign(effectiveParams(), { frame: !!withFrame });
    return NG.toSVG(lastGrid, currentShape(), p);
  }

  function saveSVG() {
    if (!lastGrid) { status('Bitte zuerst ein Bild laden.', 'error'); return; }
    var svg = IN_AI ? svgString(false) : withSettings(svgString(false));
    var base = (imageInfo && imageInfo.name ? imageInfo.name.replace(/\.[^.]+$/, '') : 'bild') + '-niogrid.svg';
    if (IN_AI) {
      var r = window.cep.fs.showSaveDialogEx('SVG speichern', '', ['svg'], base);
      if (r.err || !r.data) return;
      var path = /\.svg$/i.test(r.data) ? r.data : r.data + '.svg';
      var w = window.cep.fs.writeFile(path, svg, window.cep.encoding.UTF8);
      status(w.err ? 'Speichern fehlgeschlagen (Fehler ' + w.err + ').' : 'Gespeichert: ' + path, w.err ? 'error' : 'ok');
      return;
    }
    var blob = new Blob([svg], { type: 'image/svg+xml' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = base;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    status('SVG gespeichert (' + fmt(lastGrid.kind === 'paths' ? lastGrid.shapes : lastGrid.cells.length) + ' Formen).', 'ok');
  }

  function resolveTarget() {
    if (params.placement === 'artboard') return Promise.resolve(null);
    if (params.placement === 'auto') {
      return Promise.resolve(imageInfo && imageInfo.bounds ? imageInfo.bounds : null);
    }
    return evalJSX('ngGetTarget()').then(function (res) {
      if (!res.ok) throw new Error(res.error);
      return res.data.source === 'selection' ? res.data : null;
    });
  }

  function colorForAI(c) {
    return { name: c.name, rgb: NG.hexToRgb(c.hex), cmyk: c.cmyk || null, spot: c.spot || null, tint: c.spot ? c.tint : null };
  }

  /* Raster an Illustrator schicken. isLive: vorhandene Live-Gruppe ersetzen */
  function sendDraw(grid, target, isLive, id, replaceId) {
    var p = effectiveParams();
    var o = {
      meta: metaFor(id, target),
      replaceId: replaceId || null,
      svg: svgString(true),
      W: grid.W, H: grid.H,
      target: target,
      live: !!isLive,
      colors: grid.colors.map(colorForAI),
      bg: p.background ? colorForAI(p.bgColor) : null,
      grouped: NG.isGrouped(grid, p),
      unite: grid.kind !== 'paths' && !!p.merge && !NG.useField(grid, p) && NG.isGrouped(grid, p),
      stroke: grid.kind === 'paths' && grid.stroke > 0 ? grid.stroke : 0,
      flat: !!grid.flat
    };
    return evalJSX('ngPlace(' + JSON.stringify(o) + ')').then(function (res) {
      if (!res.ok) throw new Error(res.error);
      lastDrawn = { id: id, target: target };
      return res.data;
    });
  }

  /* ---------- Einstellungen pro Raster ---------- */
  function newId() { return 'ng' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  function settingsSnapshot() {
    var s = clone(params);
    delete s.customShapes; delete s.width;
    if (!NG.SHAPES[s.shape]) {
      var c = (params.customShapes || []).filter(function (x) { return x.id === s.shape; })[0];
      if (c) s.shapeDef = c;
    }
    return s;
  }

  function metaFor(id, target) {
    return JSON.stringify({
      id: id, v: 1,
      bounds: target || null,
      name: imageInfo ? imageInfo.name : '',
      image: cacheImage(),
      settings: settingsSnapshot()
    });
  }

  function cacheDir() {
    var p = decodeURI(window.__adobe_cep__.getSystemPath('userData') || '').replace(/^file:\/\//, '');
    return p + '/NIOgrid/Bilder';
  }

  // Arbeitsbild als data-URL (PNG bei Transparenz, sonst JPEG)
  function workDataURL() {
    var cv = document.createElement('canvas');
    cv.width = work.width; cv.height = work.height;
    var ctx = cv.getContext('2d');
    var id = ctx.createImageData(work.width, work.height);
    id.data.set(work.data);
    ctx.putImageData(id, 0, 0);
    var alpha = false;
    for (var i = 3; i < work.data.length; i += 4) if (work.data[i] < 255) { alpha = true; break; }
    return alpha ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', 0.92);
  }

  // Ausgangsbild einmal im Zwischenspeicher ablegen, damit es beim Anklicken des Rasters wieder geladen werden kann
  function cacheImage() {
    if (!imageInfo || !work) return null;
    if (imageInfo.cacheFile) return imageInfo.cacheFile;
    try {
      var url = workDataURL(), alpha = /^data:image\/png/.test(url);
      var dir = cacheDir();
      window.cep.fs.makedir(dir);
      var file = dir + '/' + newId() + (alpha ? '.png' : '.jpg');
      var w = window.cep.fs.writeFile(file, url.split(',')[1], window.cep.encoding.Base64);
      if (w.err) return null;
      imageInfo.cacheFile = file;
      return file;
    } catch (e) { return null; }
  }

  // Zwischenspeicher aufräumen: unbenutzte Bilder, die länger als CACHE_DAYS nicht gebraucht wurden
  var CACHE_DAYS = 180;
  function cleanCache() {
    evalJSX('ngCleanCache(' + JSON.stringify(cacheDir()) + ',' + CACHE_DAYS + ')').then(function (res) {
      if (res && res.ok && res.data.removed) console.log('NIOgrid: ' + res.data.removed + ' alte Bilder aus dem Zwischenspeicher gelöscht');
    });
  }

  // Gespeicherte Einstellungen übernehmen (eigene Formen bleiben, die Form des Rasters kommt dazu)
  function applySettings(settings) {
    var s = clone(settings);
    var keepShapes = params.customShapes || [];
    if (s.shapeDef && !keepShapes.some(function (c) { return c.id === s.shapeDef.id; })) keepShapes.push(s.shapeDef);
    delete s.shapeDef;
    var p = clone(NG.DEFAULTS);
    Object.keys(s).forEach(function (k) { p[k] = s[k]; });
    p.customShapes = keepShapes;
    if (!findShape(p, p.shape)) p.shape = 'circle';
    p.bgColor = NG.normColor(p.bgColor);
    p.singleColor = NG.normColor(p.singleColor);
    if (!p.placement) p.placement = 'auto';
    params = p;
    closeEditor();
    buildParamControls();
    buildShapeButtons();
    buildSlots();
  }

  // Einstellungen eines Rasters übernehmen und sein Ausgangsbild laden
  function applyMeta(d) {
    var m;
    try { m = JSON.parse(d.meta); } catch (e) { return; }
    if (!m || !m.settings) return;
    applySettings(m.settings);
    bound = { id: d.id, target: m.bounds || null, live: !!d.live };
    var same = imageInfo && m.image && imageInfo.cacheFile === m.image;
    if (same) { changed(); status('Einstellungen des ausgewählten Rasters geladen.', 'ok'); return; }
    var r = m.image ? window.cep.fs.readFile(m.image, window.cep.encoding.Base64) : { err: 1 };
    if (r.err) {
      changed();
      status('Einstellungen geladen. Das Ausgangsbild ist nicht mehr im Zwischenspeicher – bitte neu wählen.', 'error');
      return;
    }
    window.cep.fs.writeFile(m.image, r.data, window.cep.encoding.Base64); // Änderungsdatum auffrischen, damit das Aufräumen es behält
    var mime = /\.png$/i.test(m.image) ? 'image/png' : 'image/jpeg';
    loadImageFromURL('data:' + mime + ';base64,' + r.data, {
      name: m.name || 'Raster', source: 'raster', bounds: m.bounds || null, cacheFile: m.image
    }).then(function () { status('Einstellungen und Bild des ausgewählten Rasters geladen.', 'ok'); });
  }

  var polling = false;
  function pollSelection() {
    if (polling || live.busy || document.hidden) return;
    polling = true;
    evalJSX('ngSelRaster(' + JSON.stringify(bound ? bound.id : '') + ')').then(function (res) {
      polling = false;
      if (!res || !res.ok) return;
      var d = res.data;
      if (!d) {
        if (bound) { bound = null; updateVisibility(); }
        return;
      }
      if (d.same) return;
      if (lastDrawn && d.id === lastDrawn.id) { // gerade selbst gezeichnet: nichts neu laden
        bound = { id: d.id, target: lastDrawn.target, live: !!d.live };
        updateVisibility();
        return;
      }
      if (live.on) return; // während Live nicht umschalten
      applyMeta(d);
    }, function () { polling = false; });
  }

  function drawInIllustrator() {
    if (live.on) { stopLive(true); return; }
    if (!lastGrid) { status('Bitte zuerst ein Bild laden.', 'error'); return; }
    var grid = lastGrid, n = grid.cells.length;
    var btn = $('btnDraw');
    btn.disabled = true;
    status('Zeichne ' + fmt(n) + ' Formen…' + (params.merge ? ' und verschmelze sie' : ''));
    setTimeout(function () { // kurz warten, damit der Status sichtbar wird
      var t0 = Date.now();
      var rep = bound && !bound.live ? bound : null;
      (rep ? Promise.resolve(rep.target) : resolveTarget()).then(function (target) {
        return sendDraw(grid, target, false, rep ? rep.id : newId(), rep ? rep.id : null);
      }).then(function () {
        var sec = secs(t0);
        status(fmt(n) + ' Formen ' + (rep ? 'im ausgewählten Raster ersetzt' : 'gezeichnet') + (params.merge ? ' und zu Flächen verschmolzen' : '') + ' (' + sec + ' s).', 'ok');
      }).catch(function (e) {
        status(e.message || String(e), 'error');
      }).then(function () { btn.disabled = false; });
    }, 30);
  }

  /* ---------- Live-Ansicht ---------- */
  function scheduleLive() {
    if (!live.on) return;
    clearTimeout(live.timer);
    live.timer = setTimeout(runLive, 250);
  }

  function runLive() {
    if (!live.on || !lastGrid) return;
    if (live.busy) { live.dirty = true; return; }
    live.busy = true; live.dirty = false;
    var grid = lastGrid, t0 = Date.now();
    var targetP = live.target !== undefined ? Promise.resolve(live.target) : resolveTarget();
    targetP.then(function (target) {
      live.target = target;
      return sendDraw(grid, target, true, live.id);
    }).then(function (data) {
      var sec = secs(t0);
      if (data && data.hidden) live.hiddenOld = (live.hiddenOld || 0) + data.hidden;
      status('Live: ' + fmt(grid.cells.length) + ' Formen (' + sec + ' s)' +
        (live.hiddenOld ? '\nÄlteres NIOgrid-Raster an dieser Stelle ausgeblendet.' : '') +
        (params.merge && !NG.useField(grid, effectiveParams()) ? '\nEigene Formen werden erst beim Behalten vereint.' : ''), 'ok');
    }).catch(function (e) {
      status(e.message || String(e), 'error');
    }).then(function () {
      live.busy = false;
      if (live.dirty && live.on) scheduleLive();
    });
  }

  function startLive() {
    if (!lastGrid) {
      $('liveToggle').checked = false;
      status('Bitte zuerst ein Bild laden.', 'error');
      return;
    }
    live.on = true;
    live.id = newId();
    // ausgewähltes Raster: Live genau darüber, das alte wird dabei ausgeblendet
    live.target = bound && !bound.live ? bound.target : undefined;
    updateVisibility();
    runLive();
  }

  function stopLive(keep) {
    live.on = false;
    clearTimeout(live.timer);
    $('liveToggle').checked = false;
    updateVisibility();
    var ep = effectiveParams();
    var unite = keep && !!ep.merge && lastGrid && !NG.useField(lastGrid, ep) && NG.isGrouped(lastGrid, ep);
    var wait = function () {
      if (live.busy) { setTimeout(wait, 100); return; }
      if (unite) status('Vereine Formen…');
      evalJSX(keep ? 'ngLiveFinish(' + (unite ? 'true' : 'false') + ')' : 'ngLiveDiscard()').then(function (res) {
        if (!res.ok) { status(res.error, 'error'); return; }
        var hidden = live.hiddenOld; live.hiddenOld = 0;
        status(keep
          ? 'Live-Ergebnis behalten (Gruppe „NIOgrid“)' + (unite ? ', Formen vereint.' : '.') +
            (hidden ? '\nDas ältere Raster darunter bleibt ausgeblendet (Ebenen-Bedienfeld).' : '')
          : 'Live-Ergebnis entfernt.' + (res.data && res.data.shown ? ' Älteres Raster wieder eingeblendet.' : ''), 'ok');
      });
    };
    wait();
  }

  /* ================= Browser-App: Ein- und Ausgabe ohne Illustrator ================= */
  function baseName() { return imageInfo && imageInfo.name ? imageInfo.name.replace(/\.[^.]+$/, '') : 'bild'; }

  function download(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }

  function shapeCount() { return lastGrid.kind === 'paths' ? lastGrid.shapes : lastGrid.cells.length; }

  // Einstellungen als Metadaten ins SVG, damit „Projekt öffnen“ sie wieder laden kann
  function withSettings(svg) {
    var json = JSON.stringify({ app: 'NIOgrid', v: 1, version: VERSION, docSpace: docSpace, settings: settingsSnapshot() })
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return svg.replace(/(<svg[^>]*>)/, '$1\n<metadata id="niogrid-settings">' + json + '</metadata>');
  }

  function savePDF() {
    if (!lastGrid) { status('Bitte zuerst ein Bild laden.', 'error'); return; }
    var btn = $('btnPdf'); btn.disabled = true;
    status('Erzeuge PDF…');
    setTimeout(function () {
      var t0 = Date.now();
      WEB.toPDF(lastGrid, currentShape(), effectiveParams(), NG, baseName() + ' – NIOgrid').then(function (bytes) {
        download(new Blob([bytes], { type: 'application/pdf' }), baseName() + '-niogrid.pdf');
        status('PDF gespeichert (' + fmt(shapeCount()) + ' Formen, ' + fmt(Math.round(bytes.length / 1024)) + ' KB, ' + secs(t0) + ' s).\n' +
          'In Illustrator: Datei › Öffnen (oder Platzieren). Farben bleiben exakt.', 'ok');
      }).catch(function (e) { status('PDF fehlgeschlagen: ' + (e.message || e), 'error'); })
        .then(function () { btn.disabled = false; });
    }, 30);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () { return copyFallback(text); });
    }
    return copyFallback(text);
  }
  function copyFallback(text) {
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(ta); ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      if (ok) resolve(); else reject(new Error('Die Zwischenablage ist gesperrt. Bitte „SVG speichern“ verwenden.'));
    });
  }

  function copySVG() {
    if (!lastGrid) { status('Bitte zuerst ein Bild laden.', 'error'); return; }
    copyText(svgString(false)).then(function () {
      status('SVG in der Zwischenablage (' + fmt(shapeCount()) + ' Formen). In Illustrator mit Strg+V einfügen.', 'ok');
    }, function (e) { status(e.message, 'error'); });
  }

  function savePNG() {
    if (!lastGrid) { status('Bitte zuerst ein Bild laden.', 'error'); return; }
    var grid = lastGrid, p = effectiveParams();
    var k = 300 / 72; // 300 ppi
    var maxSide = 16000, maxArea = 120e6;
    k = Math.min(k, maxSide / grid.W, maxSide / grid.H, Math.sqrt(maxArea / (grid.W * grid.H)));
    var w = Math.max(1, Math.round(grid.W * k)), h = Math.max(1, Math.round(grid.H * k));
    status('Erzeuge PNG ' + fmt(w) + ' × ' + fmt(h) + ' px…');
    setTimeout(function () {
      try {
        var cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        paint(cv.getContext('2d'), grid, p, k, w, h);
        cv.toBlob(function (blob) {
          if (!blob) { status('PNG zu groß für den Browser. Bitte die Breite verkleinern.', 'error'); return; }
          download(blob, baseName() + '-niogrid.png');
          status('PNG gespeichert (' + fmt(w) + ' × ' + fmt(h) + ' px, ' + fmt(Math.round(k * 72)) + ' ppi).', 'ok');
        }, 'image/png');
      } catch (e) { status('PNG fehlgeschlagen: ' + e.message, 'error'); }
    }, 30);
  }

  /* SVG als Ausgangsbild: ohne feste Größe auf eine sinnvolle Pixelgröße bringen */
  function loadSvgText(text, name) {
    var doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    var svg = doc.querySelector('svg');
    if (!svg || doc.querySelector('parsererror')) { status('Das SVG konnte nicht gelesen werden.', 'error'); return; }
    var meta = doc.getElementById('niogrid-settings');
    if (meta) { // mit NIOgrid gespeichert: Einstellungen laden, das Bild bleibt
      applyProject(JSON.parse(meta.textContent), name);
      return;
    }
    var vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(parseFloat);
    var w = parseFloat(svg.getAttribute('width')), h = parseFloat(svg.getAttribute('height'));
    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) { if (!(w > 0) || !(h > 0) || /%/.test(svg.getAttribute('width') || '')) { w = vb[2]; h = vb[3]; } }
    if (!(w > 0) || !(h > 0)) { w = 1000; h = 1000; }
    var sc = 1600 / Math.max(w, h);
    svg.setAttribute('width', Math.round(w * sc)); svg.setAttribute('height', Math.round(h * sc));
    if (!svg.getAttribute('viewBox')) svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    var str = new XMLSerializer().serializeToString(svg);
    var url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(str);
    loadImageFromURL(url, { name: name || 'Grafik.svg', source: 'file' });
  }

  /* ---------- Projekt: Bild + Einstellungen in einer Datei ---------- */
  function saveProject() {
    if (!work) { status('Bitte zuerst ein Bild laden.', 'error'); return; }
    var proj = {
      app: 'NIOgrid', v: 1, version: VERSION, saved: new Date().toISOString(),
      name: imageInfo ? imageInfo.name : '', docSpace: docSpace,
      settings: settingsSnapshot(), customShapes: params.customShapes || [], image: workDataURL()
    };
    download(new Blob([JSON.stringify(proj)], { type: 'application/json' }), baseName() + '.niogrid');
    status('Projekt gespeichert. Mit „Projekt öffnen…“ geht es später weiter.', 'ok');
  }

  function openProject(file) {
    var r = new FileReader();
    r.onload = function () {
      var text = String(r.result);
      try {
        if (/^\s*</.test(text)) { // SVG
          var doc = new DOMParser().parseFromString(text, 'image/svg+xml');
          var meta = doc.getElementById('niogrid-settings');
          if (!meta) { status('Dieses SVG enthält keine NIOgrid-Einstellungen. Es wird als Bild geladen.'); loadSvgText(text, file.name); return; }
          applyProject(JSON.parse(meta.textContent), file.name);
          return;
        }
        applyProject(JSON.parse(text), file.name);
      } catch (e) { status('Die Datei konnte nicht gelesen werden: ' + e.message, 'error'); }
    };
    r.readAsText(file);
  }

  function applyProject(proj, from) {
    if (!proj || proj.app !== 'NIOgrid' || !proj.settings) { status('Keine NIOgrid-Datei: ' + from, 'error'); return; }
    if (proj.docSpace === 'RGB' || proj.docSpace === 'CMYK') {
      docSpace = proj.docSpace;
      try { localStorage.setItem(SPACE_KEY, docSpace); } catch (e) {}
    }
    (proj.customShapes || []).forEach(function (c) {
      if (!params.customShapes.some(function (x) { return x.id === c.id; })) params.customShapes.push(c);
    });
    applySettings(proj.settings);
    if (proj.image) {
      loadImageFromURL(proj.image, { name: proj.name || from, source: 'file' }).then(function (ok) {
        if (!ok) return;
        status('Projekt geöffnet: ' + from, 'ok');
      });
    } else {
      changed();
      status('Einstellungen aus ' + from + ' geladen' + (work ? '.' : '. Jetzt ein Bild wählen.'), 'ok');
    }
  }

  /* ---------- Letztes Bild im Browser behalten (IndexedDB) ---------- */
  function idb() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('kein IndexedDB')); return; }
      var req = indexedDB.open('niogrid', 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('kv'); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function rememberImage(ok) {
    if (IN_AI || !ok || !work) return;
    var rec = { name: imageInfo ? imageInfo.name : '', url: workDataURL() };
    idb().then(function (db) {
      var tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(rec, 'lastImage');
      tx.oncomplete = function () { db.close(); };
    }).catch(function () { /* privater Modus o. ä. */ });
  }
  function restoreImage() {
    return idb().then(function (db) {
      return new Promise(function (resolve) {
        var req = db.transaction('kv').objectStore('kv').get('lastImage');
        req.onsuccess = function () { db.close(); resolve(req.result || null); };
        req.onerror = function () { db.close(); resolve(null); };
      });
    }).then(function (rec) {
      if (!rec || !rec.url || work) return;
      return loadImageFromURL(rec.url, { name: rec.name || 'Bild', source: 'file', restored: true }).then(function (ok) {
        if (ok) status('Letztes Bild wiederhergestellt: ' + (rec.name || 'Bild'));
      });
    }).catch(function () { /* nichts gespeichert */ });
  }

  /* ---------- Eigene Form aus SVG (in Illustrator kopiert oder Datei) ---------- */
  function addShapeFromSVG(text) {
    try {
      var shape = WEB.svgToShape(text, document);
      var id = 'custom-' + Date.now().toString(36);
      params.customShapes.push({ id: id, shape: shape });
      params.shape = id;
      buildShapeButtons();
      $('shapeBox').hidden = true;
      $('shapePaste').value = '';
      status('Eigene Form übernommen (' + shape.subpaths.length + (shape.subpaths.length === 1 ? ' Pfad' : ' Pfade') + '). Zum Löschen über die Form fahren und × klicken.', 'ok');
      changed();
      return true;
    } catch (e) { status(e.message, 'error'); return false; }
  }

  function setupWeb() {
    $('webVersion').textContent = 'Browser-Version ' + VERSION;
    $('btnPdf').addEventListener('click', savePDF);
    $('btnCopySvg').addEventListener('click', copySVG);
    $('btnPng').addEventListener('click', savePNG);
    $('btnSaveProject').addEventListener('click', saveProject);
    $('projectInput').addEventListener('change', function () { var f = this.files[0]; this.value = ''; if (f) openProject(f); });

    $('btnShapeFromSvg').addEventListener('click', function () {
      var box = $('shapeBox');
      box.hidden = !box.hidden;
      if (!box.hidden) $('shapePaste').focus();
    });
    $('btnShapeCancel').addEventListener('click', function () { $('shapeBox').hidden = true; $('shapePaste').value = ''; });
    $('shapePaste').addEventListener('paste', function (e) {
      var t = e.clipboardData && e.clipboardData.getData('text/plain');
      if (t && /<svg/i.test(t)) { e.preventDefault(); addShapeFromSVG(t); }
      else setTimeout(function () { if (/<svg/i.test($('shapePaste').value)) addShapeFromSVG($('shapePaste').value); }, 0);
    });
    $('shapePaste').addEventListener('change', function () { if (this.value.trim()) addShapeFromSVG(this.value); });
    $('shapeFile').addEventListener('change', function () {
      var f = this.files[0]; this.value = '';
      if (!f) return;
      var r = new FileReader();
      r.onload = function () { addShapeFromSVG(String(r.result)); };
      r.readAsText(f);
    });

    // Strg+V: Bild (oder in Illustrator kopierte Grafik) als Ausgangsbild
    document.addEventListener('paste', function (e) {
      var t = e.target;
      if (t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && t.type !== 'checkbox' && t.type !== 'range'))) return;
      var cd = e.clipboardData;
      if (!cd) return;
      var items = cd.items || [];
      for (var i = 0; i < items.length; i++) {
        if (items[i].kind === 'file' && /^image\//.test(items[i].type)) {
          var f = items[i].getAsFile();
          if (f) {
            e.preventDefault();
            var named = f.name && f.name !== 'image.png' ? f : new File([f], 'Eingefügtes Bild.' + (f.type.split('/')[1] || 'png'), { type: f.type });
            loadFile(named);
            return;
          }
        }
      }
      var text = cd.getData('text/plain');
      if (text && /<svg[\s>]/i.test(text)) { e.preventDefault(); loadSvgText(text, 'Eingefügte Grafik.svg'); }
    });

    // Projekt- und SVG-Dateien auch per Ziehen ins Fenster
    document.addEventListener('dragover', function (e) { e.preventDefault(); });
    document.addEventListener('drop', function (e) {
      if (e.defaultPrevented) return;
      e.preventDefault();
      if (e.dataTransfer && e.dataTransfer.files.length) loadFile(e.dataTransfer.files[0]);
    });

    window.addEventListener('beforeunload', saveParams);
    restoreImage();
  }

  /* ---------- Start ---------- */
  function init() {
    if (IN_AI) applyHostSkin(); else document.body.classList.add('browser');
    buildControls();
    buildShapeButtons();
    updateVisibility();

    $('fileInput').addEventListener('change', function () { loadFile(this.files[0]); this.value = ''; });
    $('btnSvg').addEventListener('click', saveSVG);
    if (IN_AI) {
      $('btnFromSel').addEventListener('click', imageFromSelection);
      $('btnShapeFromSel').addEventListener('click', shapeFromSelection);
      $('btnDraw').addEventListener('click', drawInIllustrator);
      $('liveToggle').addEventListener('change', function () { if (this.checked) startLive(); else stopLive(true); });
      $('btnLiveDiscard').addEventListener('click', function () { stopLive(false); });
      // Farbmodus des Dokuments verfolgen
      refreshDocInfo().then(function () { refineColors(allColors()); });
      setTimeout(cleanCache, 5000); // einmal pro Start, nicht beim Öffnen stören
      setInterval(pollSelection, 800); // ausgewähltes Raster erkennen und seine Einstellungen zeigen
      try { window.__adobe_cep__.addEventListener('documentAfterActivate', function () { refreshDocInfo(); }); } catch (e) { /* ältere CEP */ }
      window.addEventListener('focus', refreshDocInfo);
    }

    var wrap = $('previewWrap');
    wrap.addEventListener('dragover', function (e) { e.preventDefault(); wrap.classList.add('dragover'); });
    wrap.addEventListener('dragleave', function () { wrap.classList.remove('dragover'); });
    wrap.addEventListener('drop', function (e) {
      e.preventDefault();
      wrap.classList.remove('dragover');
      if (e.dataTransfer.files.length) loadFile(e.dataTransfer.files[0]);
    });
    window.addEventListener('resize', function () { if (work) { render(); } });

    if (!IN_AI) {
      setupWeb();
      status('Bild wählen, hierher ziehen oder mit Strg+V einfügen. Ergebnis als PDF (exakte Farben) oder SVG für Illustrator speichern.');
    }
  }

  // für Tests im Browser
  window.NIOgridPanel = {
    loadImageFromURL: loadImageFromURL,
    params: function () { return params; },
    grid: function () { return lastGrid; },
    svg: function () { return lastGrid ? svgString(false) : null; },
    rebuildShapes: buildShapeButtons,
    setDocSpace: function (s) { docSpace = s; if (editing) buildEditor(); }
  };

  init();
})();
