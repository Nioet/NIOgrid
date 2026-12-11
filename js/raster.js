/*
 * NIOgrid – Kern-Algorithmus
 * Wandelt Bildpixel in ein Raster aus Vektorformen um.
 * Läuft im Illustrator-Panel, im Browser und in Node (für Tests).
 *
 * Formen werden als Pfade in einer Einheitsbox beschrieben (y zeigt nach unten):
 *   { w, h, subpaths: [ { pts: [ {a:[x,y], i:[x,y], o:[x,y]} ... ] } ] }
 *   a = Ankerpunkt, i = eingehender Griff, o = ausgehender Griff.
 *   w/h = Seitenverhältnis, die größere Seite ist 1.
 */
(function (root) {
  'use strict';

  var K = 0.5522847498 / 2;

  function cornerShape(points) {
    return {
      w: 1, h: 1,
      subpaths: [{ pts: points.map(function (p) { return { a: p, i: p, o: p }; }) }]
    };
  }

  var a = 0.35, b = 0.65; // Schweizerkreuz: Armbreite 0.3, Arme 1/6 länger als breit

  var SHAPES = {
    circle: {
      w: 1, h: 1,
      subpaths: [{ pts: [
        { a: [0.5, 0], i: [0.5 - K, 0], o: [0.5 + K, 0] },
        { a: [1, 0.5], i: [1, 0.5 - K], o: [1, 0.5 + K] },
        { a: [0.5, 1], i: [0.5 + K, 1], o: [0.5 - K, 1] },
        { a: [0, 0.5], i: [0, 0.5 + K], o: [0, 0.5 - K] }
      ] }]
    },
    square: cornerShape([[0, 0], [1, 0], [1, 1], [0, 1]]),
    diamond: cornerShape([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]),
    cross: cornerShape([[a, 0], [b, 0], [b, a], [1, a], [1, b], [b, b], [b, 1], [a, 1], [a, b], [0, b], [0, a], [a, a]])
  };

  var SHAPE_NAMES = {
    circle: 'Kreis', square: 'Quadrat', diamond: 'Raute', cross: 'Schweizerkreuz', custom: 'Eigene Form'
  };

  // CMYK-Palette wie im ESC-2025-Design. hex = Bildschirmdarstellung, cmyk = exakter Druckwert.
  var PALETTE_CMYK = [
    { name: 'Black', hex: '#231f20', cmyk: [0, 0, 0, 100] },
    { name: 'Magenta', hex: '#ec008c', cmyk: [0, 100, 0, 0] },
    { name: 'Cyan', hex: '#00aeef', cmyk: [100, 0, 0, 0] },
    { name: 'Yellow', hex: '#fff200', cmyk: [0, 0, 100, 0] }
  ];
  // Für RGB-Dokumente: reine Bildschirmfarben
  var PALETTE_RGB = [
    { name: 'R=0 G=0 B=0', hex: '#000000', cmyk: null },
    { name: 'R=255 G=0 B=255', hex: '#ff00ff', cmyk: null },
    { name: 'R=0 G=255 B=255', hex: '#00ffff', cmyk: null },
    { name: 'R=255 G=255 B=0', hex: '#ffff00', cmyk: null }
  ];

  var DEFAULTS = {
    shape: 'circle',
    cols: 48,
    gridType: 'square',    // square = 90°-Raster, hex = 120°-Raster (Dreiecksgitter)
    width: 600,            // Ausgabebreite in pt
    sizeMode: 'ink',       // ink | dark | light | equal
    minSize: 15,           // % der Zelle
    maxSize: 92,           // % der Zelle
    steps: 0,              // 0 = stufenlos, sonst Anzahl Größen
    threshold: 6,          // % Ton, darunter bleibt die Zelle leer
    brightness: 0,         // -100 .. 100
    contrast: 0,           // -100 .. 100
    gamma: 1,              // 0.2 .. 3
    colorMode: 'nearest',  // single | image | nearest | tone | random | layers
    layerShiftX: 0,        // Ebenen: Versatz pro Farbebene in % der Zelle (Standard: kein Versatz)
    layerShiftY: 0,
    layerSep: 60,          // Ebenen: Farbtrennung (klein = jede Farbe nur, wo sie genau passt)
    singleColor: { name: 'Black', hex: '#231f20', cmyk: [0, 0, 0, 100] },
    groupByColor: true,    // eine Gruppe pro Farbe (sonst Reihenfolge wie im Raster, wichtig bei Überlagerung)
    merge: false,          // überlappende Punkte je Farbe zu einer Fläche verschmelzen
    palette: PALETTE_CMYK,
    whiteEmpty: true,      // Palette: Zellen, die am ehesten weiß sind, leer lassen
    seed: 2025,
    background: false,
    bgColor: { name: 'Weiß', hex: '#ffffff', cmyk: [0, 0, 0, 0] }
  };

  /* Farbe als Objekt {name, hex, cmyk?, spot?, tint?} – ältere Einstellungen speicherten nur '#rrggbb' */
  function normColor(c) {
    if (typeof c === 'string') return { name: c, hex: c.toLowerCase(), cmyk: null };
    return c;
  }

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  function hexToRgb(hex) {
    var h = String(hex).replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgbToHex(r, g, b) {
    function c(v) { var s = Math.round(v).toString(16); return s.length < 2 ? '0' + s : s; }
    return '#' + c(r) + c(g) + c(b);
  }

  function luma(rgb) { return (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255; }

  // "Redmean"-Farbabstand: schnell und nah an der Wahrnehmung
  function colorDist(c1, c2) {
    var rm = (c1[0] + c2[0]) / 2;
    var dr = c1[0] - c2[0], dg = c1[1] - c2[1], db = c1[2] - c2[2];
    return (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
  }

  function mulberry32(seed) {
    var t = seed >>> 0;
    return function () {
      t += 0x6D2B79F5;
      var r = Math.imul(t ^ (t >>> 15), 1 | t);
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* Ton- und Farbkorrektur für einen Kanalwert 0..1 */
  function makeAdjust(p) {
    var br = (p.brightness || 0) / 100;
    var c = Math.max(-99, Math.min(99, p.contrast || 0)) / 100;
    var cf = Math.tan((c + 1) * Math.PI / 4);
    var g = p.gamma > 0 ? p.gamma : 1;
    return function (v) {
      v = v + br;
      v = (v - 0.5) * cf + 0.5;
      v = clamp01(v);
      return Math.pow(v, 1 / g);
    };
  }

  /**
   * Hauptfunktion.
   * img: { width, height, data } (RGBA, z. B. von getImageData)
   * p:   Parameter (siehe DEFAULTS)
   * Rückgabe: { W, H, cols, rows, cell, cells:[{x,y,s,ci}], colors:[{name,hex,rgb,cmyk}] }
   *   x/y = Zellmitte in pt (y nach unten), s = Größe der Form (längere Seite) in pt.
   */
  function buildGrid(img, params) {
    var p = Object.assign({}, DEFAULTS, params || {});
    var iw = img.width, ih = img.height, data = img.data;
    var cols = Math.max(1, Math.round(p.cols));
    var W = p.width;
    var cell = W / cols;                       // Abstand der Formen in einer Zeile
    var isHex = p.gridType === 'hex';
    var rowH = isHex ? cell * Math.sqrt(3) / 2 : cell; // 120°: Nachbarn bilden gleichseitige Dreiecke
    var rows = Math.max(1, Math.round((W * ih / iw) / rowH));
    var H = rows * rowH;
    var adj = makeAdjust(p);
    var thr = clamp01((p.threshold || 0) / 100);
    var minS = (p.minSize || 0) / 100, maxS = (p.maxSize || 0) / 100;
    var steps = Math.round(p.steps || 0);
    var rand = mulberry32(p.seed || 1);

    // Farbtabelle vorbereiten
    var colors = [];
    var colorIndex = {};
    function addColor(c) {
      var key = c.hex.toLowerCase() + (c.cmyk ? '|' + c.cmyk.join(',') : '') + (c.spot ? '|' + c.spot + '|' + c.tint : '');
      if (colorIndex[key] === undefined) {
        colorIndex[key] = colors.length;
        colors.push({
          name: c.name || c.hex, hex: c.hex.toLowerCase(), rgb: hexToRgb(c.hex), cmyk: c.cmyk || null,
          spot: c.spot || null, tint: c.spot ? (c.tint === undefined ? 100 : c.tint) : null
        });
      }
      return colorIndex[key];
    }

    var pal = (p.palette && p.palette.length ? p.palette : PALETTE_CMYK).map(function (c) {
      return { c: c, rgb: hexToRgb(c.hex), idx: -1 };
    });
    var palByTone = pal.slice().sort(function (x, y) { return luma(x.rgb) - luma(y.rgb); }); // dunkel -> hell
    var singleIdx = -1;
    var isLayers = p.colorMode === 'layers';
    var layerOff = [], bgRgb = null, sigma = 0.2;
    if (isLayers) {
      // Reihenfolge der Palette = Stapelung: erste Farbe unten, letzte oben
      pal.forEach(function (pe, q) {
        pe.idx = addColor(pe.c);
        var k = q - (pal.length - 1) / 2;
        layerOff.push([k * (p.layerShiftX || 0) / 100 * cell, k * (p.layerShiftY || 0) / 100 * cell]);
      });
      // „Keine Farbe“ = Weiß oder Schwarz im Bild. Der Hintergrund ist nur eine Fläche dahinter
      // und beeinflusst die Punktgrößen nicht.
      bgRgb = [[255, 255, 255], [0, 0, 0]];
      sigma = 0.04 + clamp01((p.layerSep === undefined ? 60 : p.layerSep) / 100) * 0.46;
    }
    function sizeFromTone(tone) { // null = leer
      if (tone < thr || tone <= 0) return null;
      var t = thr < 1 ? (tone - thr) / (1 - thr) : 1;
      if (steps >= 2) t = Math.round(t * (steps - 1)) / (steps - 1);
      else if (steps === 1) t = 1;
      var sz = cell * (minS + (maxS - minS) * t);
      return sz < 0.05 ? null : sz;
    }

    var cells = [];
    for (var r = 0; r < rows; r++) {
      var off = (isHex && (r % 2 === 1)) ? 0.5 : 0;
      var nCols = off ? cols - 1 : cols;
      for (var c = 0; c < nCols; c++) {
        // Bildbereich der Zelle mitteln
        var x0 = (c + off) / cols * iw, x1 = (c + 1 + off) / cols * iw;
        var y0 = r / rows * ih, y1 = (r + 1) / rows * ih;
        var px0 = Math.max(0, Math.floor(x0)), px1 = Math.min(iw, Math.max(px0 + 1, Math.ceil(x1)));
        var py0 = Math.max(0, Math.floor(y0)), py1 = Math.min(ih, Math.max(py0 + 1, Math.ceil(y1)));
        var sr = 0, sg = 0, sb = 0, sa = 0, n = 0;
        for (var yy = py0; yy < py1; yy++) {
          var row = yy * iw * 4;
          for (var xx = px0; xx < px1; xx++) {
            var k = row + xx * 4;
            var al = data[k + 3] / 255;
            sr += data[k] * al; sg += data[k + 1] * al; sb += data[k + 2] * al; sa += al; n++;
          }
        }
        if (n === 0 || sa / n < 0.5) continue; // transparent -> leer

        var rgb = [
          adj(sr / sa / 255) * 255,
          adj(sg / sa / 255) * 255,
          adj(sb / sa / 255) * 255
        ];
        var L = luma(rgb);
        var cx = (c + off + 0.5) * cell, cy = (r + 0.5) * rowH;

        // Ebenen: pro Palettenfarbe eine eigene Form, Größe = Anteil dieser Farbe
        if (isLayers) {
          var sims = [], sum = Math.exp(-Math.pow(Math.sqrt(colorDist(rgb, bgRgb[0])) / 765 / sigma, 2)) +
            Math.exp(-Math.pow(Math.sqrt(colorDist(rgb, bgRgb[1])) / 765 / sigma, 2));
          for (var q2 = 0; q2 < pal.length; q2++) {
            var sm = Math.exp(-Math.pow(Math.sqrt(colorDist(rgb, pal[q2].rgb)) / 765 / sigma, 2));
            sims.push(sm); sum += sm;
          }
          for (q2 = 0; q2 < pal.length; q2++) {
            var szL = sizeFromTone(sims[q2] / (sum + 1e-12));
            if (szL === null) continue;
            cells.push({ x: cx + layerOff[q2][0], y: cy + layerOff[q2][1], s: szL, ci: pal[q2].idx });
          }
          continue;
        }

        // Farbe wählen
        var ci;
        if (p.colorMode === 'image') {
          ci = addColor({ hex: rgbToHex(rgb[0], rgb[1], rgb[2]) });
        } else if (p.colorMode === 'nearest') {
          var best = null, bestD = Infinity;
          for (var q = 0; q < pal.length; q++) {
            var d = colorDist(rgb, pal[q].rgb);
            if (d < bestD) { bestD = d; best = pal[q]; }
          }
          if (p.whiteEmpty && colorDist(rgb, [255, 255, 255]) < bestD) continue;
          if (best.idx < 0) best.idx = addColor(best.c);
          ci = best.idx;
        } else if (p.colorMode === 'tone') {
          var ti = Math.min(palByTone.length - 1, Math.floor(L * palByTone.length));
          var pe = palByTone[ti];
          if (pe.idx < 0) pe.idx = addColor(pe.c);
          ci = pe.idx;
        } else if (p.colorMode === 'random') {
          var re = pal[Math.floor(rand() * pal.length)];
          if (re.idx < 0) re.idx = addColor(re.c);
          ci = re.idx;
        } else { // single
          if (singleIdx < 0) singleIdx = addColor(p.singleColor);
          ci = singleIdx;
        }

        // Größe aus dem Ton
        var t;
        if (p.sizeMode === 'equal') {
          t = 1;
        } else {
          var tone = p.sizeMode === 'light' ? L
            : p.sizeMode === 'ink' ? 1 - Math.min(rgb[0], rgb[1], rgb[2]) / 255 // Farbintensität: Abstand zu Weiß
            : 1 - L;
          if (tone < thr || tone <= 0) continue;
          t = thr < 1 ? (tone - thr) / (1 - thr) : 1;
          if (steps >= 2) t = Math.round(t * (steps - 1)) / (steps - 1);
          else if (steps === 1) t = 1;
        }
        var scale = minS + (maxS - minS) * t;
        var s = cell * scale;
        if (s < 0.05) continue;

        cells.push({ x: cx, y: cy, s: s, ci: ci });
      }
    }
    return { W: W, H: H, cols: cols, rows: rows, cell: cell, rowH: rowH, cells: cells, colors: colors };
  }

  /* Pfad einer Form an Position (Mitte cx/cy, Größe s) als SVG-Pfaddaten */
  function shapeToSvgPath(shape, cx, cy, s) {
    var ox = cx - shape.w * s / 2, oy = cy - shape.h * s / 2;
    function f(v) { return Math.round(v * 100) / 100; }
    function P(pt) { return f(ox + pt[0] * s) + ' ' + f(oy + pt[1] * s); }
    var d = '';
    shape.subpaths.forEach(function (sp) {
      var pts = sp.pts;
      if (!pts.length) return;
      d += 'M' + P(pts[0].a);
      for (var i = 0; i < pts.length; i++) {
        var p0 = pts[i], p1 = pts[(i + 1) % pts.length];
        var straight = p0.o[0] === p0.a[0] && p0.o[1] === p0.a[1] && p1.i[0] === p1.a[0] && p1.i[1] === p1.a[1];
        if (straight) d += 'L' + P(p1.a);
        else d += 'C' + P(p0.o) + ' ' + P(p1.i) + ' ' + P(p1.a);
      }
      d += 'Z';
    });
    return d;
  }

  /* ---------- Verschmelzen ----------
   * Jede Farbe wird zu einer einzigen Fläche (zusammengesetzter Pfad), wie Pathfinder „Vereinen“:
   * Die Außenkontur besteht aus exakten Kreisbögen der Punkte, einzelne Punkte bleiben exakte Kreise.
   * Lücken zwischen Punkten behalten ebenfalls ihre exakte Form aus Kreisbögen.
   * Vorgehen: Abstandsfeld G(p) = min(|p - c_i| - r_i) abtasten, Kontur G = 0 mit Marching Squares
   * suchen, jeden Konturpunkt seinem Kreis zuordnen und daraus exakte Bögen bauen.
   */
  function useField(grid, p) {
    return !!p.merge && p.shape === 'circle' && grid.colors.length <= 24 && p.colorMode !== 'image';
  }

  var TAU = Math.PI * 2;
  function f2(v) { return Math.round(v * 100) / 100; }
  function mod2pi(a) { a %= TAU; return a < 0 ? a + TAU : a; }

  /* Bogen um (cx,cy) mit Radius r ab Winkel a0 über sweep (rad, mit Vorzeichen) als kubische Kurven */
  function arcCubics(cx, cy, r, a0, sweep) {
    var n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9));
    var d = '', step = sweep / n, k = 4 / 3 * Math.tan(step / 4);
    for (var i = 0; i < n; i++) {
      var t1 = a0 + i * step, t2 = t1 + step;
      var c1 = Math.cos(t1), s1 = Math.sin(t1), c2 = Math.cos(t2), s2 = Math.sin(t2);
      d += 'C' + f2(cx + r * (c1 - k * s1)) + ' ' + f2(cy + r * (s1 + k * c1)) + ' ' +
        f2(cx + r * (c2 + k * s2)) + ' ' + f2(cy + r * (s2 - k * c2)) + ' ' + f2(cx + r * c2) + ' ' + f2(cy + r * s2);
    }
    return d;
  }
  function circlePath(cx, cy, r, positive) {
    return 'M' + f2(cx + r) + ' ' + f2(cy) + arcCubics(cx, cy, r, 0, positive ? TAU : -TAU) + 'Z';
  }

  /* Exakte Vereinigung von Kreisen: Für jeden Kreis die Bögen bestimmen, die kein anderer Kreis
     überdeckt, und diese an den Schnittpunkten zu geschlossenen Konturen verketten. Alle Bögen laufen
     im selben Drehsinn um ihren Kreis, dadurch haben Außenkonturen und Lücken entgegengesetzte
     Richtung und „nonzero“ füllt korrekt. Keine Abtastung, keine Näherung. */
  function mergeColor(list, grid) {
    var n0 = list.length, rmax = 0, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    var dots = [];
    for (var q = 0; q < n0; q++) {
      var c = list[q], r = c.s / 2;
      if (!(r > 0)) continue;
      dots.push({ x: c.x, y: c.y, r: r, dead: false });
      if (r > rmax) rmax = r;
      if (c.x < minX) minX = c.x; if (c.x > maxX) maxX = c.x;
      if (c.y < minY) minY = c.y; if (c.y > maxY) maxY = c.y;
    }
    var n = dots.length;
    if (!n) return '';
    var eps = 1e-7 * Math.max(1, rmax);

    // Raster-Index für Nachbarn
    var B = Math.max(2 * rmax, 1e-6), bnx = Math.floor((maxX - minX) / B) + 1, bny = Math.floor((maxY - minY) / B) + 1;
    var buckets = new Array(bnx * bny), bi, bj;
    for (q = 0; q < n; q++) {
      var k = Math.floor((dots[q].y - minY) / B) * bnx + Math.floor((dots[q].x - minX) / B);
      (buckets[k] || (buckets[k] = [])).push(q);
    }
    function neighbors(i, fn) {
      var d = dots[i], ix = Math.floor((d.x - minX) / B), iy = Math.floor((d.y - minY) / B);
      for (bj = Math.max(0, iy - 1); bj <= Math.min(bny - 1, iy + 1); bj++) {
        for (bi = Math.max(0, ix - 1); bi <= Math.min(bnx - 1, ix + 1); bi++) {
          var bk = buckets[bj * bnx + bi];
          if (bk) for (var t = 0; t < bk.length; t++) if (bk[t] !== i) fn(bk[t]);
        }
      }
    }

    // Kreise entfernen, die ganz in einem anderen liegen (bei gleichen Kreisen bleibt einer)
    for (q = 0; q < n; q++) {
      (function (i) {
        var a = dots[i];
        neighbors(i, function (j) {
          if (a.dead) return;
          var b = dots[j];
          if (b.dead) return;
          var d = Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
          if (d + a.r <= b.r + eps && !(Math.abs(a.r - b.r) <= eps && d <= eps && i < j)) a.dead = true;
        });
      })(q);
    }

    var arcs = [], byCircle = new Array(n), out = '';
    for (q = 0; q < n; q++) {
      var A = dots[q];
      if (A.dead) continue;
      var iv = [];
      neighbors(q, function (j) {
        var Bd = dots[j];
        if (Bd.dead) return;
        var dx = Bd.x - A.x, dy = Bd.y - A.y, d = Math.sqrt(dx * dx + dy * dy);
        if (d >= A.r + Bd.r - eps) return;          // berühren sich nicht
        if (d + Bd.r <= A.r + eps) return;           // B liegt in A
        var cosA = (A.r * A.r + d * d - Bd.r * Bd.r) / (2 * A.r * d);
        var al = Math.acos(Math.max(-1, Math.min(1, cosA))), phi = Math.atan2(dy, dx);
        iv.push({ s: mod2pi(phi - al), len: 2 * al, o: j });
      });
      if (!iv.length) { out += circlePath(A.x, A.y, A.r, true); continue; }
      iv.sort(function (u, v) { return u.s - v.s; });
      var s0 = iv[0].s, E = s0 + iv[0].len, eo = iv[0].o, gaps = [];
      for (var t = 1; t < iv.length; t++) {
        var I = iv[t];
        if (I.s <= E + 1e-12) { if (I.s + I.len > E) { E = I.s + I.len; eo = I.o; } }
        else { gaps.push({ a: E, ao: eo, b: I.s, bo: I.o }); E = I.s + I.len; eo = I.o; }
      }
      if (E < s0 + TAU - 1e-12) gaps.push({ a: E, ao: eo, b: s0 + TAU, bo: iv[0].o });
      else { // Überdeckung reicht über den Anfang hinaus: betroffene Lücken kürzen
        var wrap = E - TAU;
        gaps = gaps.filter(function (g) {
          if (g.b <= wrap + 1e-12) return false;
          if (g.a < wrap) { g.a = wrap; g.ao = eo; }
          return true;
        });
      }
      byCircle[q] = [];
      gaps.forEach(function (g) {
        if (g.b - g.a < 1e-10) return;
        var arc = {
          c: q, a: g.a, b: g.b, next: g.bo, used: false,
          sx: A.x + A.r * Math.cos(g.a), sy: A.y + A.r * Math.sin(g.a),
          ex: A.x + A.r * Math.cos(g.b), ey: A.y + A.r * Math.sin(g.b)
        };
        arcs.push(arc); byCircle[q].push(arc);
      });
    }

    // Startpunkte aller Bögen für die Suche nach dem Anschluss
    var tolB = Math.max(rmax * 0.02, 1e-4), hs = {};
    function hk(x, y) { return Math.floor(x / tolB) + ',' + Math.floor(y / tolB); }
    arcs.forEach(function (a) { var key = hk(a.sx, a.sy); (hs[key] || (hs[key] = [])).push(a); });
    function follow(a) {
      var best = null, bd = Infinity, list2 = byCircle[a.next] || [];
      list2.forEach(function (b) {
        if (b.used && b !== first) return;
        var d = (b.sx - a.ex) * (b.sx - a.ex) + (b.sy - a.ey) * (b.sy - a.ey);
        if (d < bd) { bd = d; best = b; }
      });
      if (best && bd < tolB * tolB) return best;
      // Ausnahme (z. B. drei Kreise in einem Punkt): nächster freier Startpunkt in der Nähe
      var gx = Math.floor(a.ex / tolB), gy = Math.floor(a.ey / tolB);
      best = null; bd = Infinity;
      for (var yy = gy - 1; yy <= gy + 1; yy++) for (var xx = gx - 1; xx <= gx + 1; xx++) {
        (hs[xx + ',' + yy] || []).forEach(function (b) {
          if (b.used && b !== first) return;
          var d = (b.sx - a.ex) * (b.sx - a.ex) + (b.sy - a.ey) * (b.sy - a.ey);
          if (d < bd) { bd = d; best = b; }
        });
      }
      return best;
    }
    var first = null;
    for (q = 0; q < arcs.length; q++) {
      if (arcs[q].used) continue;
      first = arcs[q];
      var cur = first, d2 = 'M' + f2(first.sx) + ' ' + f2(first.sy), guard = 0;
      while (cur && guard++ < arcs.length + 1) {
        cur.used = true;
        var C = dots[cur.c];
        d2 += arcCubics(C.x, C.y, C.r, cur.a, cur.b - cur.a);
        var nx = follow(cur);
        if (!nx || nx === first) break;
        cur = nx;
      }
      out += d2 + 'Z';
    }
    return out;
  }

  function mergedPaths(grid) {
    if (grid._merged) return grid._merged;
    var by = grid.colors.map(function () { return []; });
    grid.cells.forEach(function (c) { by[c.ci].push(c); });
    grid._merged = by.map(function (list) { return list.length ? mergeColor(list, grid) : ''; });
    return grid._merged;
  }

  /* Zeichenreihenfolge: gruppiert = Farbe für Farbe (wie die Gruppen in Illustrator), sonst wie im Raster */
  function isGrouped(grid, p) { return p.groupByColor !== false && grid.colors.length <= 24; }

  function orderedCells(grid, p) {
    if (!isGrouped(grid, p)) return grid.cells;
    var by = grid.colors.map(function () { return []; });
    grid.cells.forEach(function (c) { by[c.ci].push(c); });
    return [].concat.apply([], by);
  }

  function toSVG(grid, shape, p) {
    p = Object.assign({}, DEFAULTS, p || {});
    var W = grid.W.toFixed(2), H = grid.H.toFixed(2);
    var out = [];
    out.push('<?xml version="1.0" encoding="UTF-8"?>');
    out.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + W + 'pt" height="' + H + 'pt" viewBox="0 0 ' + W + ' ' + H + '">');
    out.push('<g id="NIOgrid">');
    if (p.frame) { // unsichtbarer Rahmen, damit Illustrator beim Import die volle Fläche kennt
      out.push('<rect id="ng-rahmen" x="0" y="0" width="' + W + '" height="' + H + '" fill="none" stroke="none"/>');
    }
    if (p.background) {
      out.push('<rect id="Hintergrund" x="0" y="0" width="' + W + '" height="' + H + '" fill="' + normColor(p.bgColor).hex + '"/>');
    }
    var rule = shape.subpaths.length > 1 ? ' fill-rule="evenodd"' : '';
    if (useField(grid, p)) { // eine Fläche (zusammengesetzter Pfad) pro Farbe
      mergedPaths(grid).forEach(function (d, ci) {
        if (d) out.push('<path id="ng-c' + ci + '" fill="' + grid.colors[ci].hex + '" fill-rule="nonzero" d="' + d + '"/>');
      });
    } else if (isGrouped(grid, p)) {
      var byColor = grid.colors.map(function () { return []; });
      grid.cells.forEach(function (c) { byColor[c.ci].push(c); });
      byColor.forEach(function (list, ci) {
        if (!list.length) return;
        out.push('<g id="ng-c' + ci + '" fill="' + grid.colors[ci].hex + '"' + rule + '>');
        list.forEach(function (c) { out.push('<path d="' + shapeToSvgPath(shape, c.x, c.y, c.s) + '"/>'); });
        out.push('</g>');
      });
    } else {
      grid.cells.forEach(function (c, i) {
        out.push('<path id="ng' + c.ci + '_' + i + '" fill="' + grid.colors[c.ci].hex + '"' + rule + ' d="' + shapeToSvgPath(shape, c.x, c.y, c.s) + '"/>');
      });
    }
    out.push('</g>');
    out.push('</svg>');
    return out.join('\n');
  }

  var api = {
    SHAPES: SHAPES,
    SHAPE_NAMES: SHAPE_NAMES,
    PALETTE_CMYK: PALETTE_CMYK,
    PALETTE_RGB: PALETTE_RGB,
    luma: luma,
    DEFAULTS: DEFAULTS,
    buildGrid: buildGrid,
    shapeToSvgPath: shapeToSvgPath,
    toSVG: toSVG,
    isGrouped: isGrouped,
    useField: useField,
    mergedPaths: mergedPaths,
    orderedCells: orderedCells,
    normColor: normColor,
    hexToRgb: hexToRgb,
    rgbToHex: rgbToHex
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NIOgrid = api;
})(this);
