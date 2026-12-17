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
    pattern: 'dots',       // dots = Punktraster, organic = organisches Muster, lines = Linienraster, stripes = Streifen
    orgScale: 30,          // organisch: Strukturen über die Breite
    orgDensity: 0,         // organisch: -100 (wenig Fläche) .. 100 (viel Fläche)
    orgInfluence: 70,      // organisch: wie stark das Bild die Breite der Formen steuert, %
    orgStyle: 'fill',      // fill = Flächen, outline = Konturlinien, lines = Mittellinien gleicher Stärke
    orgSeed: 1,            // organisch: Variante
    strokeWidth: 1,        // Konturlinien: Stärke in pt (bezogen auf die Ausgabebreite)
    lineCount: 60,         // Linien: Anzahl über die Breite
    lineAngle: 90,         // Linien: Winkel in Grad (90 = senkrecht, 0 = waagerecht)
    stripeCount: 36,       // Streifen: Anzahl über die Breite
    stripeAngle: 90,       // Streifen: Winkel in Grad (90 = senkrecht)
    stripeIrregular: 60,   // Streifen: wie unterschiedlich breit, %
    stripeSkew: 30,        // Streifen: Breitenverlauf über die Streifen (-100 links breit .. 100 rechts breit)
    stripeWave: 35,        // Streifen: wie stark die Streifen schwingen, %
    stripeWaveLen: 1.5,    // Streifen: Bögen über die Länge
    stripeGap: 0,          // Streifen: Lücke zwischen den Streifen, % der Breite
    stripeShade: 0,        // Streifen: dunklere Kante auf einer Seite, % der Breite
    stripeColors: 'blend', // blend = Verlauf durch die Palette, cycle = der Reihe nach, random = zufällig, image = aus dem Bild
    stripeSeed: 1,         // Streifen: Variante
    stripeClip: true,      // Streifen: am Rahmen beschneiden (sonst laufen sie über den Rand hinaus)
    stripeOverhang: 5,     // Streifen ohne Beschnitt: höchstens so weit hinaus, % der kürzeren Seite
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
    return grid.kind !== 'paths' && !!p.merge && p.shape === 'circle' && grid.colors.length <= 24 && p.colorMode !== 'image';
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
  function isGrouped(grid, p) { return grid.kind === 'paths' ? !grid.flat : (p.groupByColor !== false && grid.colors.length <= 24); }

  function orderedCells(grid, p) {
    if (!isGrouped(grid, p)) return grid.cells;
    var by = grid.colors.map(function () { return []; });
    grid.cells.forEach(function (c) { by[c.ci].push(c); });
    return [].concat.apply([], by);
  }

  function toSVG(grid, shape, p) {
    p = Object.assign({}, DEFAULTS, p || {});
    var W = grid.W.toFixed(2), H = grid.H.toFixed(2);
    var o = grid.over || 0, O = (-o).toFixed(2), OW = (grid.W + 2 * o).toFixed(2), OH = (grid.H + 2 * o).toFixed(2);
    var out = [];
    out.push('<?xml version="1.0" encoding="UTF-8"?>');
    // mit Überstand (Streifen ohne Beschnitt): Zeichenfläche ringsum größer, der Rahmen bleibt bei 0 0 W H
    out.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + OW + 'pt" height="' + OH + 'pt" viewBox="' + O + ' ' + O + ' ' + OW + ' ' + OH + '">');
    out.push('<g id="NIOgrid">');
    if (p.frame) { // unsichtbarer Rahmen, damit Illustrator beim Import die volle Fläche kennt
      out.push('<rect id="ng-rahmen" x="0" y="0" width="' + W + '" height="' + H + '" fill="none" stroke="none"/>');
    }
    if (p.background) {
      out.push('<rect id="Hintergrund" x="' + O + '" y="' + O + '" width="' + OW + '" height="' + OH + '" fill="' + normColor(p.bgColor).hex + '"/>');
    }
    var rule = shape.subpaths.length > 1 ? ' fill-rule="evenodd"' : '';
    if (grid.kind === 'paths' && grid.flat) { // Streifen: Pfade in Zeichenreihenfolge, Farbe im Namen ng<Farbe>_<Nr>
      grid.paths.forEach(function (pa, i) {
        out.push('<path id="ng' + pa.ci + '_' + i + '" fill="' + grid.colors[pa.ci].hex + '" fill-rule="' + pa.rule + '" d="' + pa.d + '"/>');
      });
    } else if (grid.kind === 'paths') { // organisch / Linien: eine Gruppe pro Farbe mit einem Pfad
      grid.paths.forEach(function (pa) {
        var col = grid.colors[pa.ci].hex;
        var st = grid.stroke > 0
          ? ' fill="none" stroke="' + col + '" stroke-width="' + f2(grid.stroke) + '" stroke-linecap="round" stroke-linejoin="round"'
          : ' fill="' + col + '"';
        out.push('<g id="ng-c' + pa.ci + '"' + st + '>');
        out.push('<path' + (grid.stroke > 0 ? '' : ' fill-rule="' + pa.rule + '"') + ' d="' + pa.d + '"/>');
        out.push('</g>');
      });
    } else if (useField(grid, p)) { // eine Fläche (zusammengesetzter Pfad) pro Farbe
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

  /* ---------- Weitere Muster: organisch (Turing-Muster) und Linien ----------
   * Beide liefern statt Zellen fertige Pfade: grid.kind = 'paths', grid.paths = [{ ci, d, rule }].
   * grid.stroke > 0 heißt: Konturlinien (nur Linie, keine Fläche) mit dieser Stärke in pt.
   */

  /* Ton pro Bildpunkt wie bei den Punkten (Farbintensität, Dunkelheit, Helligkeit oder gleich).
     Liefert nx × ny Werte 0..1, -1 = durchsichtig. */
  function toneOf(rgb, mode) {
    if (mode === 'equal') return 1;
    if (mode === 'light') return luma(rgb);
    if (mode === 'ink') return 1 - Math.min(rgb[0], rgb[1], rgb[2]) / 255;
    return 1 - luma(rgb);
  }
  function toneMap(img, p, nx, ny) {
    var iw = img.width, ih = img.height, data = img.data, adj = makeAdjust(p);
    var out = new Float32Array(nx * ny);
    for (var j = 0; j < ny; j++) {
      var py0 = Math.floor(j / ny * ih), py1 = Math.min(ih, Math.max(py0 + 1, Math.ceil((j + 1) / ny * ih)));
      for (var i = 0; i < nx; i++) {
        var px0 = Math.floor(i / nx * iw), px1 = Math.min(iw, Math.max(px0 + 1, Math.ceil((i + 1) / nx * iw)));
        var sr = 0, sg = 0, sb = 0, sa = 0, n = 0;
        for (var y = py0; y < py1; y++) {
          for (var x = px0, k = (y * iw + px0) * 4; x < px1; x++, k += 4) {
            var al = data[k + 3] / 255;
            sr += data[k] * al; sg += data[k + 1] * al; sb += data[k + 2] * al; sa += al; n++;
          }
        }
        out[j * nx + i] = (!n || sa / n < 0.5) ? -1
          : toneOf([adj(sr / sa / 255) * 255, adj(sg / sa / 255) * 255, adj(sb / sa / 255) * 255], p.sizeMode);
      }
    }
    return out;
  }
  // Ton (0..1) -> Anteil 0..1 mit Schwelle und Stufen wie bei den Punkten; null = leer
  function makeLevel(p) {
    var thr = clamp01((p.threshold || 0) / 100), steps = Math.round(p.steps || 0);
    return function (tone) {
      if (p.sizeMode === 'equal') return tone < 0 ? null : 1;
      if (tone < thr || tone <= 0) return null;
      var t = thr < 1 ? (tone - thr) / (1 - thr) : 1;
      if (steps >= 2) t = Math.round(t * (steps - 1)) / (steps - 1);
      else if (steps === 1) t = 1;
      return t;
    };
  }

  /* Box-Weichzeichner (zweimal = fast gaußförmig), getrennt nach Zeilen und Spalten, Rand fortgesetzt */
  function boxBlur(src, nx, ny, r, tmp, dst) {
    var i, j, s, w = 2 * r + 1;
    for (j = 0; j < ny; j++) {
      var o = j * nx;
      s = 0;
      for (i = -r; i <= r; i++) s += src[o + Math.min(nx - 1, Math.max(0, i))];
      for (i = 0; i < nx; i++) {
        tmp[o + i] = s / w;
        s += src[o + Math.min(nx - 1, i + r + 1)] - src[o + Math.max(0, i - r)];
      }
    }
    for (i = 0; i < nx; i++) {
      s = 0;
      for (j = -r; j <= r; j++) s += tmp[Math.min(ny - 1, Math.max(0, j)) * nx + i];
      for (j = 0; j < ny; j++) {
        dst[j * nx + i] = s / w;
        s += tmp[Math.min(ny - 1, j + r + 1) * nx + i] - tmp[Math.max(0, j - r) * nx + i];
      }
    }
  }
  function blur2(src, nx, ny, r, tmp, mid, dst) { boxBlur(src, nx, ny, r, tmp, mid); boxBlur(mid, nx, ny, r, tmp, dst); }

  /* Turing-Muster (Aktivator/Inhibitor): Nahbereich verstärkt, Umgebung hemmt.
     Ergebnis -1..1, Streifenabstand etwa ORG_PERIOD Felder. Wird zwischengespeichert. */
  var ORG_PERIOD = 12, orgCache = null;
  function turingField(nx, ny, seed) {
    var key = nx + 'x' + ny + '#' + seed;
    if (orgCache && orgCache.key === key) return orgCache.u;
    var N = nx * ny, u = new Float32Array(N), a = new Float32Array(N), b = new Float32Array(N);
    var t1 = new Float32Array(N), t2 = new Float32Array(N), rnd = mulberry32(seed || 1), i, it;
    for (i = 0; i < N; i++) u[i] = rnd() * 2 - 1;
    for (it = 0; it < 200; it++) {
      blur2(u, nx, ny, 2, t1, t2, a);
      blur2(u, nx, ny, 5, t1, t2, b);
      var lo = Infinity, hi = -Infinity;
      for (i = 0; i < N; i++) {
        u[i] += 0.05 * Math.tanh(4 * (a[i] - b[i])); // weich, ergibt lange Labyrinth-Linien
        if (u[i] < lo) lo = u[i]; if (u[i] > hi) hi = u[i];
      }
      var sc = hi > lo ? 2 / (hi - lo) : 1;
      for (i = 0; i < N; i++) u[i] = (u[i] - lo) * sc - 1;
    }
    blur2(u, nx, ny, 1, t1, t2, a); // glätten, damit die Konturen weich verlaufen
    orgCache = { key: key, u: a };
    return a;
  }

  /* Konturen (Wert 0) eines Feldes mit Marching Squares. Feldpunkt (i,j) liegt bei (i*dx, j*dy).
     Liefert Linienzüge [{ pts:[[x,y]...], closed }]. */
  function contours(v, nx, ny, dx, dy) {
    var segs = [], E = nx * ny;
    function hE(i, j) { return j * nx + i; }       // Kante (i,j)-(i+1,j)
    function vE(i, j) { return E + j * nx + i; }   // Kante (i,j)-(i,j+1)
    var ptx = {}, pty = {};
    function pt(id, i0, j0, i1, j1) {
      if (ptx[id] === undefined) {
        var a = v[j0 * nx + i0], b = v[j1 * nx + i1], t = a / (a - b);
        ptx[id] = (i0 + (i1 - i0) * t) * dx; pty[id] = (j0 + (j1 - j0) * t) * dy;
      }
      return id;
    }
    for (var j = 0; j < ny - 1; j++) {
      for (var i = 0; i < nx - 1; i++) {
        var v0 = v[j * nx + i], v1 = v[j * nx + i + 1], v2 = v[(j + 1) * nx + i + 1], v3 = v[(j + 1) * nx + i];
        var c = (v0 > 0 ? 1 : 0) | (v1 > 0 ? 2 : 0) | (v2 > 0 ? 4 : 0) | (v3 > 0 ? 8 : 0);
        if (c === 0 || c === 15) continue;
        var e = [];
        if ((c & 1) !== (c >> 1 & 1)) e[0] = pt(hE(i, j), i, j, i + 1, j);
        if ((c >> 1 & 1) !== (c >> 2 & 1)) e[1] = pt(vE(i + 1, j), i + 1, j, i + 1, j + 1);
        if ((c >> 3 & 1) !== (c >> 2 & 1)) e[2] = pt(hE(i, j + 1), i, j + 1, i + 1, j + 1);
        if ((c & 1) !== (c >> 3 & 1)) e[3] = pt(vE(i, j), i, j, i, j + 1);
        if (c === 5 || c === 10) {
          var mid = (v0 + v1 + v2 + v3) > 0;
          if ((c === 5) === mid) { segs.push([e[0], e[1]], [e[2], e[3]]); }
          else { segs.push([e[3], e[0]], [e[1], e[2]]); }
        } else {
          var two = e.filter(function (x) { return x !== undefined; });
          segs.push([two[0], two[1]]);
        }
      }
    }
    // Segmente an gemeinsamen Kantenpunkten verketten
    var at = {};
    segs.forEach(function (s, k) { (at[s[0]] || (at[s[0]] = [])).push(k); (at[s[1]] || (at[s[1]] = [])).push(k); });
    var used = new Uint8Array(segs.length), out = [];
    function walk(k, from) {
      var ids = [from], cur = k, p = from;
      while (cur >= 0 && !used[cur]) {
        used[cur] = 1;
        var s = segs[cur], q = s[0] === p ? s[1] : s[0];
        ids.push(q);
        var nb = at[q], nxt = -1;
        for (var m = 0; m < nb.length; m++) if (!used[nb[m]]) { nxt = nb[m]; break; }
        cur = nxt; p = q;
      }
      return ids;
    }
    var order = [];
    for (var k = 0; k < segs.length; k++) { // offene Enden zuerst (Linien, die am Rand enden)
      if (at[segs[k][0]].length === 1) order.push([k, segs[k][0]]);
      else if (at[segs[k][1]].length === 1) order.push([k, segs[k][1]]);
    }
    for (k = 0; k < segs.length; k++) order.push([k, segs[k][0]]);
    order.forEach(function (o) {
      if (used[o[0]]) return;
      var ids = walk(o[0], o[1]), closed = ids.length > 2 && ids[0] === ids[ids.length - 1];
      if (closed) ids.pop();
      if (ids.length < 2) return;
      out.push({ pts: ids.map(function (id) { return [ptx[id], pty[id]]; }), closed: closed });
    });
    return out;
  }

  /* Punkte ausdünnen (Douglas-Peucker), Form bleibt bis auf tol erhalten */
  function simplify(pts, tol) {
    if (pts.length < 4) return pts;
    var keep = new Uint8Array(pts.length), stack = [[0, pts.length - 1]], t2 = tol * tol;
    keep[0] = keep[pts.length - 1] = 1;
    while (stack.length) {
      var r = stack.pop(), a = pts[r[0]], b = pts[r[1]], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
      var best = -1, bd = t2;
      for (var i = r[0] + 1; i < r[1]; i++) {
        var px = pts[i][0] - a[0], py = pts[i][1] - a[1], d;
        if (L > 0) { var cr = px * dy - py * dx; d = cr * cr / L; } else d = px * px + py * py;
        if (d > bd) { bd = d; best = i; }
      }
      if (best > 0) { keep[best] = 1; stack.push([r[0], best], [best, r[1]]); }
    }
    return pts.filter(function (p, i) { return keep[i]; });
  }
  function simplifyClosed(pts, tol) {
    if (pts.length < 6) return pts;
    var h = pts.length >> 1;
    var a = simplify(pts.slice(0, h + 1), tol), b = simplify(pts.slice(h).concat([pts[0]]), tol);
    return a.slice(0, -1).concat(b.slice(0, -1));
  }

  /* Weiche Kurve durch alle Punkte (Catmull-Rom als kubische Bézierkurven) */
  function smoothPath(pts, closed, moveTo) {
    var n = pts.length;
    if (n < 2) return '';
    var d = (moveTo === false ? 'L' : 'M') + f2(pts[0][0]) + ' ' + f2(pts[0][1]);
    if (n === 2) return d + 'L' + f2(pts[1][0]) + ' ' + f2(pts[1][1]) + (closed ? 'Z' : '');
    function P(i) { return closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]; }
    var last = closed ? n : n - 1;
    for (var i = 0; i < last; i++) {
      var p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
      d += 'C' + f2(p1[0] + (p2[0] - p0[0]) / 6) + ' ' + f2(p1[1] + (p2[1] - p0[1]) / 6) + ' ' +
        f2(p2[0] - (p3[0] - p1[0]) / 6) + ' ' + f2(p2[1] - (p3[1] - p1[1]) / 6) + ' ' + f2(p2[0]) + ' ' + f2(p2[1]);
    }
    return d + (closed ? 'Z' : '');
  }

  /* Ausdünnen (Zhang-Suen): Maske wird auf 1 Pixel breite Mittellinien reduziert */
  function thin(m, nx, ny) {
    var del = [], changed = true, pass, i, j, k;
    function at(i, j) { return i < 0 || j < 0 || i >= nx || j >= ny ? 0 : m[j * nx + i]; }
    while (changed) {
      changed = false;
      for (pass = 0; pass < 2; pass++) {
        del.length = 0;
        for (j = 0; j < ny; j++) {
          for (i = 0; i < nx; i++) {
            k = j * nx + i;
            if (!m[k]) continue;
            var p2 = at(i, j - 1), p3 = at(i + 1, j - 1), p4 = at(i + 1, j), p5 = at(i + 1, j + 1),
              p6 = at(i, j + 1), p7 = at(i - 1, j + 1), p8 = at(i - 1, j), p9 = at(i - 1, j - 1);
            var b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
            if (b < 2 || b > 6) continue;
            var a = (!p2 && p3) + (!p3 && p4) + (!p4 && p5) + (!p5 && p6) + (!p6 && p7) + (!p7 && p8) + (!p8 && p9) + (!p9 && p2);
            if (a !== 1) continue;
            if (pass === 0 ? (p2 && p4 && p6) || (p4 && p6 && p8) : (p2 && p4 && p8) || (p2 && p6 && p8)) continue;
            del.push(k);
          }
        }
        for (k = 0; k < del.length; k++) m[del[k]] = 0;
        if (del.length) changed = true;
      }
    }
    return m;
  }

  /* Mittellinien einer Maske als Linienzüge (Feldkoordinaten). Kurze Seitenäste unter minLen fallen weg. */
  function skeletonLines(mask, nx, ny, minLen) {
    var m = thin(mask, nx, ny), N = nx * ny;
    // Nachbarn: waagrecht/senkrecht immer, diagonal nur ohne gemeinsamen geraden Nachbarn (keine Scheinkreuzungen)
    function nb(k) {
      var i = k % nx, j = (k - i) / nx, out = [];
      var n = j > 0 && m[k - nx], s = j < ny - 1 && m[k + nx], w = i > 0 && m[k - 1], e = i < nx - 1 && m[k + 1];
      if (n) out.push(k - nx); if (s) out.push(k + nx); if (w) out.push(k - 1); if (e) out.push(k + 1);
      if (j > 0 && i > 0 && m[k - nx - 1] && !n && !w) out.push(k - nx - 1);
      if (j > 0 && i < nx - 1 && m[k - nx + 1] && !n && !e) out.push(k - nx + 1);
      if (j < ny - 1 && i > 0 && m[k + nx - 1] && !s && !w) out.push(k + nx - 1);
      if (j < ny - 1 && i < nx - 1 && m[k + nx + 1] && !s && !e) out.push(k + nx + 1);
      return out;
    }
    var deg = new Uint8Array(N), k, list = [];
    for (k = 0; k < N; k++) if (m[k]) { deg[k] = nb(k).length; list.push(k); }
    var seen = new Set(), paths = [];
    function ek(a, b) { return a < b ? a * N + b : b * N + a; }
    function walk(start, next) {
      var path = [start], prev = start, cur = next;
      seen.add(ek(start, next));
      while (deg[cur] === 2 && cur !== start) {
        path.push(cur);
        var ns = nb(cur), nx2 = -1;
        for (var q = 0; q < ns.length; q++) if (ns[q] !== prev && !seen.has(ek(cur, ns[q]))) { nx2 = ns[q]; break; }
        if (nx2 < 0) break;
        seen.add(ek(cur, nx2)); prev = cur; cur = nx2;
      }
      path.push(cur);
      return path;
    }
    list.forEach(function (k) {
      if (deg[k] === 2) return;
      if (deg[k] === 0) { paths.push({ px: [k], closed: false }); return; }
      nb(k).forEach(function (n) {
        if (seen.has(ek(k, n))) return;
        var px = walk(k, n);
        // Seitenast: ein Ende frei, das andere an einer Verzweigung, und kurz
        var a = deg[px[0]], b = deg[px[px.length - 1]];
        if (((a === 1 && b >= 3) || (b === 1 && a >= 3)) && px.length < minLen) return;
        paths.push({ px: px, closed: false });
      });
    });
    list.forEach(function (k) { // geschlossene Ringe ohne Verzweigung
      if (deg[k] !== 2) return;
      nb(k).forEach(function (n) {
        if (seen.has(ek(k, n))) return;
        var px = walk(k, n);
        if (px[px.length - 1] === k) px.pop();
        paths.push({ px: px, closed: true });
      });
    });
    return paths.map(function (pa) {
      return { pts: pa.px.map(function (k) { var i = k % nx; return [i, (k - i) / nx]; }), closed: pa.closed };
    });
  }

  /* Linienzug glätten (gleitender Mittelwert), Enden bleiben fest */
  function relax(pts, closed, passes) {
    var n = pts.length;
    if (n < 3) return pts;
    for (var it = 0; it < passes; it++) {
      var o = pts.slice();
      for (var i = 0; i < n; i++) {
        if (!closed && (i === 0 || i === n - 1)) continue;
        var a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
        o[i] = [(a[0] + 2 * pts[i][0] + b[0]) / 4, (a[1] + 2 * pts[i][1] + b[1]) / 4];
      }
      pts = o;
    }
    return pts;
  }

  function patternColor(p) { return normColor(p.singleColor || DEFAULTS.singleColor); }
  function pathGrid(img, p, W, H, extra) {
    var c = patternColor(p);
    var g = {
      kind: 'paths', W: W, H: H, cols: 0, rows: 0, cell: 0, cells: [], paths: [], stroke: 0, shapes: 0,
      colors: [{ name: c.name || c.hex, hex: c.hex.toLowerCase(), rgb: hexToRgb(c.hex), cmyk: c.cmyk || null,
        spot: c.spot || null, tint: c.spot ? (c.tint === undefined ? 100 : c.tint) : null }]
    };
    return Object.assign(g, extra || {});
  }

  /* Organisches Muster: Turing-Feld, Schwelle je nach Bildton verschoben.
     Dunkle Stellen (je nach „Größe nach“) bekommen breitere Formen. */
  function buildOrganic(img, p) {
    var W = p.width, H = W * img.height / img.width;
    var nx = Math.max(16, Math.min(900, Math.round((p.orgScale || 30) * ORG_PERIOD)));
    var ny = Math.max(16, Math.round(nx * H / W));
    if (ny > 900) { nx = Math.max(16, Math.round(nx * 900 / ny)); ny = 900; }
    var u = turingField(nx, ny, p.orgSeed || 1);
    var tone = toneMap(img, p, nx, ny), level = makeLevel(p);
    var dens = Math.max(-100, Math.min(100, p.orgDensity || 0)) / 100;
    var infl = clamp01((p.orgInfluence === undefined ? 70 : p.orgInfluence) / 100);
    var outline = p.orgStyle === 'outline', center = p.orgStyle === 'lines';
    // Flächen: Rand mit „außen“ auffüllen, damit alle Konturen geschlossen sind
    var pad = outline || center ? 0 : 1, mx = nx + 2 * pad, my = ny + 2 * pad, v = new Float32Array(mx * my);
    v.fill(-1);
    for (var j = 0; j < ny; j++) {
      for (var i = 0; i < nx; i++) {
        var t = tone[j * nx + i], val;
        if (t < 0) val = -1;
        else {
          var lv = level(t);
          lv = lv === null ? 0 : lv;
          // Schwelle: Dichte verschiebt überall, der Bildton verschiebt je nach Einfluss
          val = u[j * nx + i] + dens * 0.9 + infl * 2.2 * (lv - 0.5);
          if (lv === 0 && infl > 0) val = Math.min(val, -0.05);
        }
        if (val === 0) val = 1e-6;
        v[(j + pad) * mx + i + pad] = val;
      }
    }
    var dx = W / (nx - 1), dy = H / (ny - 1);
    if (center) { // Mittellinien: alle gleich stark, runde Enden
      var mask = new Uint8Array(nx * ny);
      for (var q = 0; q < mask.length; q++) mask[q] = v[q] > 0 ? 1 : 0;
      var sk = skeletonLines(mask, nx, ny, ORG_PERIOD * 0.4), cd = '';
      sk.forEach(function (ln) {
        var pts = relax(ln.pts, ln.closed, 8).map(function (q) { return [q[0] * dx, q[1] * dy]; });
        if (pts.length === 1) { cd += 'M' + f2(pts[0][0]) + ' ' + f2(pts[0][1]) + 'l0.01 0'; return; }
        pts = ln.closed ? simplifyClosed(pts, Math.min(dx, dy) * 0.25) : simplify(pts, Math.min(dx, dy) * 0.25);
        cd += smoothPath(pts, ln.closed);
      });
      return pathGrid(img, p, W, H, {
        cols: nx, rows: ny, shapes: sk.length, stroke: Math.max(0.05, +p.strokeWidth || 1), center: true,
        paths: cd ? [{ ci: 0, d: cd, rule: 'nonzero' }] : []
      });
    }
    var lines = contours(v, mx, my, dx, dy), tol = Math.min(dx, dy) * 0.12, d = '';
    lines.forEach(function (ln) {
      var pts = ln.pts;
      if (pad) pts = pts.map(function (q) { // zurück in die Fläche verschieben und am Rand begrenzen
        return [Math.max(0, Math.min(W, q[0] - dx)), Math.max(0, Math.min(H, q[1] - dy))];
      });
      pts = ln.closed ? simplifyClosed(pts, tol) : simplify(pts, tol);
      d += smoothPath(pts, ln.closed);
    });
    var sw = outline ? Math.max(0.05, +p.strokeWidth || 1) : 0;
    return pathGrid(img, p, W, H, {
      cols: nx, rows: ny, shapes: lines.length, stroke: sw,
      paths: d ? [{ ci: 0, d: d, rule: 'evenodd' }] : []
    });
  }

  /* Linienraster: parallele Linien im Winkel lineAngle, Stärke nach Bildton (Min./Max. % des Abstands) */
  function buildLines(img, p) {
    var W = p.width, H = W * img.height / img.width;
    var n = Math.max(2, Math.round(p.lineCount || 60)), sp = W / n;
    var ang = (p.lineAngle === undefined ? 90 : +p.lineAngle) * Math.PI / 180;
    var dir = [Math.cos(ang), -Math.sin(ang)], nrm = [Math.sin(ang), Math.cos(ang)];
    var cx = W / 2, cy = H / 2;
    var minS = (p.minSize || 0) / 100, maxS = (p.maxSize || 0) / 100, level = makeLevel(p);
    // Tonkarte etwas feiner als der Linienabstand
    var res = Math.max(sp / 3, Math.max(W, H) / 900), tx = Math.max(2, Math.round(W / res)), ty = Math.max(2, Math.round(H / res));
    var tone = toneMap(img, p, tx, ty);
    function toneAt(x, y) {
      var fx = Math.max(0, Math.min(tx - 1, x / W * tx - 0.5)), fy = Math.max(0, Math.min(ty - 1, y / H * ty - 0.5));
      var i0 = Math.floor(fx), j0 = Math.floor(fy), i1 = Math.min(tx - 1, i0 + 1), j1 = Math.min(ty - 1, j0 + 1);
      var a = tone[j0 * tx + i0], b = tone[j0 * tx + i1], c = tone[j1 * tx + i0], e = tone[j1 * tx + i1];
      if (a < 0 || b < 0 || c < 0 || e < 0) return -1;
      var u = fx - i0, w = fy - j0;
      return (a * (1 - u) + b * u) * (1 - w) + (c * (1 - u) + e * u) * w;
    }
    function widthAt(x, y) {
      var t = toneAt(x, y);
      if (t < 0) return 0;
      var lv = level(t);
      return lv === null ? 0 : sp * (minS + (maxS - minS) * lv);
    }
    var half = (Math.abs(nrm[0]) * W + Math.abs(nrm[1]) * H) / 2;
    var count = Math.floor(2 * half / sp) + 1, start = -(count - 1) / 2 * sp;
    var d = '', shapes = 0, step = Math.max(0.25, sp / 2);
    for (var k = 0; k < count; k++) {
      var off = start + k * sp, ox = cx + nrm[0] * off, oy = cy + nrm[1] * off;
      // Abschnitt der Linie innerhalb der Fläche (Schnitt mit dem Rechteck)
      var t0 = -Infinity, t1 = Infinity, ok = true;
      [[ox, dir[0], W], [oy, dir[1], H]].forEach(function (s) {
        if (Math.abs(s[1]) < 1e-12) { if (s[0] < 0 || s[0] > s[2]) ok = false; return; }
        var a = (0 - s[0]) / s[1], b = (s[2] - s[0]) / s[1];
        t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
      });
      if (!ok || t1 - t0 < 1e-6) continue;
      var m = Math.max(1, Math.ceil((t1 - t0) / step)), run = [];
      var flush = function (tipEnd) {
        if (run.length >= 2 || (run.length === 1 && run[0].w > 0)) {
          var top = run.map(function (q) { return [q.x + nrm[0] * q.w / 2, q.y + nrm[1] * q.w / 2]; });
          var bot = run.map(function (q) { return [q.x - nrm[0] * q.w / 2, q.y - nrm[1] * q.w / 2]; }).reverse();
          d += smoothPath(top, false) + smoothPath(bot, false, false).replace(/^L/, 'L') + 'Z';
          shapes++;
        }
        run = [];
      };
      var prevW = 0, prevT = t0;
      for (var q = 0; q <= m; q++) {
        var t = t0 + (t1 - t0) * q / m, x = ox + dir[0] * t, y = oy + dir[1] * t, w = widthAt(x, y);
        if (w > 1e-3) {
          if (!run.length && q > 0 && prevW <= 1e-3) { // Spitze am Anfang
            var tm = (prevT + t) / 2;
            run.push({ x: ox + dir[0] * tm, y: oy + dir[1] * tm, w: 0 });
          }
          run.push({ x: x, y: y, w: w });
        } else if (run.length) {
          var te = (prevT + t) / 2; // Spitze am Ende
          run.push({ x: ox + dir[0] * te, y: oy + dir[1] * te, w: 0 });
          flush();
        }
        prevW = w; prevT = t;
      }
      flush();
    }
    return pathGrid(img, p, W, H, {
      cols: n, rows: count, shapes: shapes,
      paths: d ? [{ ci: 0, d: d, rule: 'nonzero' }] : []
    });
  }

  /* ---------- Streifen: mehrfarbige, leicht unregelmäßige Bänder wie Stoffbahnen ----------
   * Die Grenzen zwischen den Streifen schwingen gemeinsam (glatte Wellen über Länge und Breite),
   * dazu ein wenig eigene Bewegung pro Grenze. Breiten zufällig und mit Verlauf (asymmetrisch).
   * Der Bildton steuert die Breite entlang des Streifens (Min./Max., Schwelle wie beim Linienraster).
   * grid.flat: Pfade werden in ihrer Reihenfolge gezeichnet (Überlappungen), nicht nach Farbe gruppiert. */
  function colorEntry(c) {
    return { name: c.name || c.hex, hex: c.hex.toLowerCase(), rgb: hexToRgb(c.hex), cmyk: c.cmyk || null,
      spot: c.spot || null, tint: c.spot ? (c.tint === undefined ? 100 : c.tint) : null };
  }
  function r1(v) { return Math.round(v * 10) / 10; }
  function mixColor(a, b, t) {
    if (t <= 0.001) return a;
    if (t >= 0.999) return b;
    var ra = hexToRgb(a.hex), rb = hexToRgb(b.hex);
    var hex = rgbToHex(ra[0] + (rb[0] - ra[0]) * t, ra[1] + (rb[1] - ra[1]) * t, ra[2] + (rb[2] - ra[2]) * t);
    var ca = !a.spot && a.cmyk, cb = !b.spot && b.cmyk;
    var cmyk = ca && cb ? ca.map(function (v, i) { return r1(v + (cb[i] - v) * t); }) : null;
    return { name: cmyk ? 'C=' + Math.round(cmyk[0]) + ' M=' + Math.round(cmyk[1]) + ' Y=' + Math.round(cmyk[2]) + ' K=' + Math.round(cmyk[3]) : hex, hex: hex, cmyk: cmyk };
  }
  function shadeColor(c, amt) { // dunkler: RGB abdunkeln, CMYK mit mehr Schwarz
    var rgb = hexToRgb(c.hex), hex = rgbToHex(rgb[0] * (1 - amt), rgb[1] * (1 - amt), rgb[2] * (1 - amt));
    var base = c.cmyk ? c.cmyk.map(function (v) { return c.spot && c.tint !== undefined && c.tint !== null ? v * c.tint / 100 : v; }) : null;
    var cmyk = base ? [r1(base[0]), r1(base[1]), r1(base[2]), r1(Math.min(100, base[3] + amt * 100))] : null;
    return { name: (c.name || c.hex) + ' dunkel', hex: hex, cmyk: cmyk };
  }
  // Polygon an einem Rechteck abschneiden (Sutherland-Hodgman)
  function clipRect(pts, x0, y0, x1, y1) {
    function clip(list, inside, cut) {
      var out = [];
      for (var i = 0; i < list.length; i++) {
        var a = list[i], b = list[(i + 1) % list.length], ia = inside(a), ib = inside(b);
        if (ia) out.push(a);
        if (ia !== ib) out.push(cut(a, b));
      }
      return out;
    }
    function cx(x0) { return function (a, b) { var t = (x0 - a[0]) / (b[0] - a[0]); return [x0, a[1] + (b[1] - a[1]) * t]; }; }
    function cy(y0) { return function (a, b) { var t = (y0 - a[1]) / (b[1] - a[1]); return [a[0] + (b[0] - a[0]) * t, y0]; }; }
    pts = clip(pts, function (q) { return q[0] >= x0; }, cx(x0));
    if (pts.length) pts = clip(pts, function (q) { return q[0] <= x1; }, cx(x1));
    if (pts.length) pts = clip(pts, function (q) { return q[1] >= y0; }, cy(y0));
    if (pts.length) pts = clip(pts, function (q) { return q[1] <= y1; }, cy(y1));
    return pts;
  }
  function polyArea(pts) {
    var a = 0;
    for (var i = 0, n = pts.length; i < n; i++) { var p = pts[i], q = pts[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; }
    return Math.abs(a) / 2;
  }

  function buildStripes(img, p) {
    var W = p.width, H = W * img.height / img.width;
    var n = Math.max(2, Math.min(400, Math.round(p.stripeCount || 36)));
    var ang = (p.stripeAngle === undefined ? 90 : +p.stripeAngle) * Math.PI / 180;
    var dir = [Math.cos(ang), -Math.sin(ang)], nrm = [Math.sin(ang), Math.cos(ang)];
    var cx = W / 2, cy = H / 2;
    // ohne Beschnitt: Streifen laufen höchstens um den Überstand (pt) über den Rahmen hinaus
    var clipOn = p.stripeClip !== false;
    var over = clipOn ? 0 : Math.max(0, Math.min(50, +p.stripeOverhang || 0)) / 100 * Math.min(W, H);
    var halfA = (Math.abs(nrm[0]) * W + Math.abs(nrm[1]) * H) / 2;   // quer
    var halfL = (Math.abs(dir[0]) * W + Math.abs(dir[1]) * H) / 2;   // längs
    var span = 2 * halfA, sp = span / n;
    var rand = mulberry32((Math.round(p.stripeSeed || 1) * 7919 + 17) >>> 0);
    var irr = clamp01((p.stripeIrregular || 0) / 100);
    var skew = Math.max(-100, Math.min(100, +p.stripeSkew || 0)) / 100;
    var A = clamp01((p.stripeWave || 0) / 100) * 0.16 * span;        // Ausschlag in pt
    var freq = Math.max(0.1, +p.stripeWaveLen || 1.5);
    var gap = Math.min(0.95, Math.max(0, (p.stripeGap || 0) / 100));
    var shade = Math.min(0.9, Math.max(0, (p.stripeShade || 0) / 100));
    var minS = Math.min(1, (p.minSize || 0) / 100), level = makeLevel(p);

    // Breiten: zufällig, ab und zu ein schmaler Streifen, dazu ein Verlauf über die Breite (asymmetrisch)
    function width(pos) {
      var w = 1 + irr * (rand() * 2 - 1) * 0.85;
      if (rand() < irr * 0.25) w *= 0.45;
      return w * Math.max(0.15, 1 + skew * 1.6 * (Math.max(0, Math.min(1, pos)) - 0.5));
    }
    var vis = [], visSum = 0, k, j, q;
    for (k = 0; k < n; k++) { vis.push(width((k + 0.5) / n)); visSum += vis[k]; }
    var unit = span / visSum;
    // Zusätzliche Streifen außen, damit der Rand trotz Schwung gefüllt bleibt
    var need = A * 1.4 + 2 * sp + 1.5 * over, left = [], right = [], acc;
    for (acc = 0; acc < need;) { left.push(width(0)); acc += left[left.length - 1] * unit; }
    for (acc = 0; acc < need;) { right.push(width(1)); acc += right[right.length - 1] * unit; }
    var extra = left.length, ws = left.reverse().concat(vis, right), N = ws.length;
    var bnd = [], x = -halfA;
    for (k = 0; k < extra; k++) x -= ws[k] * unit;
    bnd.push(x);
    for (k = 0; k < N; k++) { x += ws[k] * unit; bnd.push(x); }

    // Wellen: gemeinsam (über Länge u und Breite s) plus eigene Bewegung jeder Grenze
    var waves = [
      { fu: freq, fs: (rand() * 2 - 1) * 0.6, ph: rand() * TAU, a: 0.62 },
      { fu: freq * (1.6 + rand() * 0.5), fs: (rand() * 2 - 1) * 1.1, ph: rand() * TAU, a: 0.28 },
      { fu: freq * (0.45 + rand() * 0.2), fs: (rand() * 2 - 1) * 0.4, ph: rand() * TAU, a: 0.35 }
    ];
    var own = bnd.map(function () { return { ph: rand() * TAU, f: freq * (1 + rand()), a: (rand() * 2 - 1) * irr * 0.12 }; });
    var margin = sp + 1.5 * over, len = 2 * (halfL + margin);
    var m = Math.max(24, Math.min(2000, Math.max(Math.ceil(len / Math.min(sp * 0.5, len / 500)), Math.ceil(freq * 2.2 * 60))));
    var NB = bnd.length, X = new Float32Array(NB * (m + 1));
    for (j = 0; j < NB; j++) {
      var s = (bnd[j] + halfA) / span;
      for (q = 0; q <= m; q++) {
        var u = q / m, dsp = 0;
        for (var wv = 0; wv < waves.length; wv++) {
          var W0 = waves[wv];
          dsp += W0.a * Math.sin(TAU * (W0.fu * u + W0.fs * s) + W0.ph);
        }
        X[j * (m + 1) + q] = bnd[j] + A * dsp + own[j].a * 2 * sp * Math.sin(TAU * own[j].f * u + own[j].ph);
      }
    }

    // Bildton
    var res = Math.max(sp / 3, Math.max(W, H) / 900), tx = Math.max(2, Math.round(W / res)), ty = Math.max(2, Math.round(H / res));
    var tone = toneMap(img, p, tx, ty);
    function toneAt(px, py) {
      var fx = Math.max(0, Math.min(tx - 1, px / W * tx - 0.5)), fy = Math.max(0, Math.min(ty - 1, py / H * ty - 0.5));
      var i0 = Math.floor(fx), j0 = Math.floor(fy), i1 = Math.min(tx - 1, i0 + 1), j1 = Math.min(ty - 1, j0 + 1);
      var a = tone[j0 * tx + i0], b = tone[j0 * tx + i1], c = tone[j1 * tx + i0], e = tone[j1 * tx + i1];
      if (a < 0 || b < 0 || c < 0 || e < 0) return -1;
      var uu = fx - i0, vv = fy - j0;
      return (a * (1 - uu) + b * uu) * (1 - vv) + (c * (1 - uu) + e * uu) * vv;
    }
    function factorAt(px, py) {
      var t = toneAt(px, py);
      if (t < 0) return 0;
      var lv = level(t);
      return lv === null ? 0 : minS + (1 - minS) * lv; // volle Breite bei vollem Ton, Min. % bei wenig Ton
    }
    function world(a, t) { return [cx + nrm[0] * a + dir[0] * t, cy + nrm[1] * a + dir[1] * t]; }

    // Farben
    var colors = [], cIdx = {};
    function addColor(c) {
      var key = c.hex.toLowerCase() + (c.cmyk ? '|' + c.cmyk.join(',') : '') + (c.spot ? '|' + c.spot + '|' + c.tint : '');
      if (cIdx[key] === undefined) { cIdx[key] = colors.length; colors.push(colorEntry(c)); }
      return cIdx[key];
    }
    var pal = (p.palette && p.palette.length ? p.palette : PALETTE_CMYK).map(normColor);
    var mode = p.stripeColors || 'blend', prevPick = -1;
    var adj = makeAdjust(p), iw = img.width, ih = img.height, data = img.data;
    function stripeColor(k, samples) {
      var pos = Math.max(0, Math.min(1, (k - extra + 0.5) / n));
      if (mode === 'image') {
        var r = 0, g = 0, b = 0, cnt = 0;
        samples.forEach(function (pt) {
          if (pt[0] < 0 || pt[1] < 0 || pt[0] > W || pt[1] > H) return;
          var ix = Math.min(iw - 1, Math.floor(pt[0] / W * iw)), iy = Math.min(ih - 1, Math.floor(pt[1] / H * ih)), o = (iy * iw + ix) * 4;
          if (data[o + 3] < 128) return;
          r += data[o]; g += data[o + 1]; b += data[o + 2]; cnt++;
        });
        if (!cnt) return null;
        return { hex: rgbToHex(adj(r / cnt / 255) * 255, adj(g / cnt / 255) * 255, adj(b / cnt / 255) * 255) };
      }
      if (pal.length === 1) return pal[0];
      if (mode === 'cycle') return pal[((k - extra) % pal.length + pal.length) % pal.length];
      if (mode === 'random') {
        var pick = Math.floor(rand() * pal.length);
        if (pick === prevPick) pick = (pick + 1 + Math.floor(rand() * (pal.length - 1))) % pal.length;
        prevPick = pick;
        return pal[pick];
      }
      // Verlauf: Palettenfarben gleichmäßig über die Breite verteilt, dazwischen gemischt
      var f = pos * (pal.length - 1), i0 = Math.min(pal.length - 2, Math.floor(f));
      return mixColor(pal[i0], pal[i0 + 1], f - i0);
    }

    var paths = [], tol = Math.max(W, H) / 6000; // fein genug, dass die Kanten glatt wirken
    var bleed = gap > 0 ? 0 : Math.max(0.1, sp * 0.012); // ohne Lücke leicht überlappen: keine Blitzer zwischen den Flächen
    function emit(top, bot, ci) {
      var poly = clipRect(top.concat(bot.reverse()), -over, -over, W + over, H + over);
      if (!clipOn && !poly.some(function (q) { return q[0] >= 0 && q[0] <= W && q[1] >= 0 && q[1] <= H; })) return; // ganz außerhalb
      if (poly.length < 3 || polyArea(poly) < tol * tol) return;
      poly = simplifyClosed(poly, tol);
      if (poly.length < 3) return;
      var d = 'M' + f2(poly[0][0]) + ' ' + f2(poly[0][1]);
      for (var i = 1; i < poly.length; i++) d += 'L' + f2(poly[i][0]) + ' ' + f2(poly[i][1]);
      paths.push({ ci: ci, d: d + 'Z', rule: 'nonzero' });
    }
    var shapes = 0;
    for (k = 0; k < N; k++) {
      // Abtastung längs: Mitte, halbe Breite, Bildfaktor
      var C = [], HW = [], FF = [], T = [], centers = [];
      var ov0 = clipOn ? 0 : (0.25 + 0.75 * rand()) * over, ov1 = clipOn ? 0 : (0.25 + 0.75 * rand()) * over; // ohne Beschnitt: Enden versetzt, bis zum Überstand
      for (q = 0; q <= m; q++) {
        var L = X[k * (m + 1) + q], R = X[(k + 1) * (m + 1) + q];
        var t = -halfL - margin + len * q / m, c = (L + R) / 2;
        var wp = world(c, t);
        C.push(c); T.push(t); HW.push(Math.abs(R - L) / 2 * (1 - gap) + bleed); FF.push(factorAt(wp[0], wp[1]));
        centers.push(wp);
      }
      if (!clipOn) { // ohne Beschnitt: nur so weit, wie der Streifen im Rahmen liegt, plus ein versetztes Stück darüber hinaus
        var qa = -1, qb = -1;
        for (q = 0; q <= m; q++) {
          var hw0 = HW[q];
          if ([-hw0, 0, hw0].some(function (o) { var w0 = world(C[q] + o, T[q]); return w0[0] >= 0 && w0[0] <= W && w0[1] >= 0 && w0[1] <= H; })) {
            if (qa < 0) qa = q;
            qb = q;
          }
        }
        if (qa < 0) continue;
        // Randstreifen, die nur mit einer Welle kurz in den Rahmen ragen, weglassen (sonst bleiben Stummel)
        var ca = C[Math.round((qa + qb) / 2)], ta = -Infinity, tb = Infinity, ok = true;
        [[cx + nrm[0] * ca, dir[0], W], [cy + nrm[1] * ca, dir[1], H]].forEach(function (e) {
          if (Math.abs(e[1]) < 1e-12) { if (e[0] < 0 || e[0] > e[2]) ok = false; return; }
          var a0 = -e[0] / e[1], a1 = (e[2] - e[0]) / e[1];
          ta = Math.max(ta, Math.min(a0, a1)); tb = Math.min(tb, Math.max(a0, a1));
        });
        var chord = ok && tb > ta ? tb - ta : 0;
        if (chord === 0 || T[qb] - T[qa] < 0.6 * chord) continue;
        for (q = 0; q <= m; q++) if (T[q] < T[qa] - ov0 || T[q] > T[qb] + ov1) FF[q] = 0;
      }
      var col = stripeColor(k, centers);
      if (!col) continue;
      var ci = addColor(col), sci = shade > 0 ? addColor(shadeColor(normColor(col), 0.28)) : -1;
      // Abschnitte, wo der Bildfaktor > 0 ist; spitze Enden an Unterbrechungen
      var run = [];
      var flush = function () {
        if (run.length >= 2) {
          var top = [], bot = [], stop = [], sbot = [];
          run.forEach(function (r) {
            var hw = r.hw * r.f;
            top.push(world(r.c - hw, r.t)); bot.push(world(r.c + hw, r.t));
            if (sci >= 0) { stop.push(world(r.c - hw, r.t)); sbot.push(world(r.c - hw + 2 * hw * shade, r.t)); }
          });
          var before = paths.length;
          emit(top, bot, ci);
          if (sci >= 0) emit(stop, sbot, sci);
          if (paths.length > before) shapes++;
        }
        run = [];
      };
      for (q = 0; q <= m; q++) {
        if (FF[q] > 1e-3) {
          if (!run.length && q > 0) run.push({ c: (C[q - 1] + C[q]) / 2, t: (T[q - 1] + T[q]) / 2, hw: HW[q], f: 0 });
          run.push({ c: C[q], t: T[q], hw: HW[q], f: FF[q] });
        } else if (run.length) {
          run.push({ c: (C[q - 1] + C[q]) / 2, t: (T[q - 1] + T[q]) / 2, hw: HW[q], f: 0 });
          flush();
        }
      }
      flush();
    }
    return {
      kind: 'paths', flat: true, W: W, H: H, over: over, cols: n, rows: n, cell: 0, cells: [], paths: paths, stroke: 0, shapes: shapes,
      colors: colors
    };
  }

  function buildPattern(img, p) {
    p = Object.assign({}, DEFAULTS, p || {});
    if (p.pattern === 'organic') return buildOrganic(img, p);
    if (p.pattern === 'lines') return buildLines(img, p);
    if (p.pattern === 'stripes') return buildStripes(img, p);
    return buildGrid(img, p);
  }

  var api = {
    SHAPES: SHAPES,
    SHAPE_NAMES: SHAPE_NAMES,
    PALETTE_CMYK: PALETTE_CMYK,
    PALETTE_RGB: PALETTE_RGB,
    luma: luma,
    DEFAULTS: DEFAULTS,
    buildGrid: buildGrid,
    buildPattern: buildPattern,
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
