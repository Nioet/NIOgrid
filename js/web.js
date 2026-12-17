/* NIOgrid – Helfer nur für die Browser-App (ohne Illustrator):
   PDF-Export mit exakten CMYK- und Volltonfarben, eigene Formen aus SVG, Farbfelder aus ASE/SVG.
   Keine Abhängigkeit vom Panel; window.NIOgridWeb (bzw. module.exports in Node). */
(function (root) {
  'use strict';

  /* ---------- SVG-Pfaddaten ----------
     Liest beliebige Pfaddaten (absolut/relativ, M L H V C S Q T A Z) und liefert Teilpfade
     aus kubischen Segmenten: [{ start:[x,y], segs:[[c1x,c1y,c2x,c2y,x,y], ...], closed }] */
  function parsePath(d) {
    var toks = String(d).match(/[a-df-z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi) || [];
    var i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, lc = null, lq = null, cur = null, out = [];
    function num() { return parseFloat(toks[i++]); }
    function isNum() { return i < toks.length && !/^[a-z]$/i.test(toks[i]); }
    function begin(px, py) { cur = { start: [px, py], segs: [], closed: false }; out.push(cur); }
    function ensure() { if (!cur) begin(x, y); }
    function cubic(c1x, c1y, c2x, c2y, ex, ey) { ensure(); cur.segs.push([c1x, c1y, c2x, c2y, ex, ey]); x = ex; y = ey; }
    function line(ex, ey) { cubic(x, y, ex, ey, ex, ey); }
    while (i < toks.length) {
      if (/^[a-z]$/i.test(toks[i])) cmd = toks[i++];
      else if (!cmd) { i++; continue; }
      var rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
      if (C === 'Z') {
        if (cur) { cur.closed = true; x = cur.start[0]; y = cur.start[1]; cur = null; }
        lc = lq = null;
        continue;
      }
      if (!isNum()) { i++; continue; }
      if (C === 'M') {
        x = num() + ox; y = num() + oy; begin(x, y); sx = x; sy = y;
        cmd = rel ? 'l' : 'L'; lc = lq = null;
      } else if (C === 'L') { line(num() + ox, num() + oy); lc = lq = null; }
      else if (C === 'H') { line(num() + ox, y); lc = lq = null; }
      else if (C === 'V') { line(x, num() + oy); lc = lq = null; }
      else if (C === 'C') {
        var a1 = num() + ox, b1 = num() + oy, a2 = num() + ox, b2 = num() + oy, ex = num() + ox, ey = num() + oy;
        cubic(a1, b1, a2, b2, ex, ey); lc = [a2, b2]; lq = null;
      } else if (C === 'S') {
        var r1x = lc ? 2 * x - lc[0] : x, r1y = lc ? 2 * y - lc[1] : y;
        var s2x = num() + ox, s2y = num() + oy, sex = num() + ox, sey = num() + oy;
        cubic(r1x, r1y, s2x, s2y, sex, sey); lc = [s2x, s2y]; lq = null;
      } else if (C === 'Q' || C === 'T') {
        var qx, qy;
        if (C === 'Q') { qx = num() + ox; qy = num() + oy; } else { qx = lq ? 2 * x - lq[0] : x; qy = lq ? 2 * y - lq[1] : y; }
        var qex = num() + ox, qey = num() + oy;
        cubic(x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y), qex + 2 / 3 * (qx - qex), qey + 2 / 3 * (qy - qey), qex, qey);
        lq = [qx, qy]; lc = null;
      } else if (C === 'A') {
        var rx = Math.abs(num()), ry = Math.abs(num()), rot = num(), large = num(), sweep = num(), aex = num() + ox, aey = num() + oy;
        arcToCubics(x, y, rx, ry, rot, large, sweep, aex, aey).forEach(function (s) { cubic(s[0], s[1], s[2], s[3], s[4], s[5]); });
        x = aex; y = aey; lc = lq = null;
      } else { i++; }
    }
    void sx; void sy;
    return out.filter(function (sp) { return sp.segs.length || sp.closed; });
  }

  // Ellipsenbogen (SVG-Endpunktform) als kubische Segmente
  function arcToCubics(x1, y1, rx, ry, phiDeg, fa, fs, x2, y2) {
    if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) return [[x1, y1, x2, y2, x2, y2]];
    var phi = phiDeg * Math.PI / 180, cp = Math.cos(phi), sp = Math.sin(phi);
    var dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
    var x1p = cp * dx + sp * dy, y1p = -sp * dx + cp * dy;
    var lam = x1p * x1p / (rx * rx) + y1p * y1p / (ry * ry);
    if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
    var num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
    var den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    var co = Math.sqrt(Math.max(0, num / den)) * (fa == fs ? -1 : 1); // eslint-disable-line eqeqeq
    var cxp = co * rx * y1p / ry, cyp = -co * ry * x1p / rx;
    var cx = cp * cxp - sp * cyp + (x1 + x2) / 2, cy = sp * cxp + cp * cyp + (y1 + y2) / 2;
    function ang(ux, uy, vx, vy) {
      var a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
      return a;
    }
    var t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    var dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!+fs && dt > 0) dt -= 2 * Math.PI; else if (+fs && dt < 0) dt += 2 * Math.PI;
    var n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9)), step = dt / n, k = 4 / 3 * Math.tan(step / 4), out = [];
    function P(t, r1, r2) { // Punkt bzw. Ableitung auf der Ellipse
      var ex = r1 * Math.cos(t), ey = r2 * Math.sin(t);
      return [cx + cp * ex - sp * ey, cy + sp * ex + cp * ey];
    }
    function D(t) {
      var ex = -rx * Math.sin(t), ey = ry * Math.cos(t);
      return [cp * ex - sp * ey, sp * ex + cp * ey];
    }
    for (var q = 0; q < n; q++) {
      var a = t1 + q * step, b = a + step, pa = P(a, rx, ry), pb = P(b, rx, ry), da = D(a), db = D(b);
      out.push([pa[0] + k * da[0], pa[1] + k * da[1], pb[0] - k * db[0], pb[1] - k * db[1], pb[0], pb[1]]);
    }
    return out;
  }

  /* ---------- Eigene Form aus SVG ----------
     Alle Pfade, Rechtecke, Kreise usw. einer SVG-Datei (z. B. aus Illustrator kopiert) werden zu einer
     NIOgrid-Form { w, h, subpaths:[{ pts:[{a,i,o}] }] } im Einheitsquadrat. Braucht das DOM (Transformationen). */
  function elementPathData(el) {
    var n = el.tagName.toLowerCase(), g = function (a) { return parseFloat(el.getAttribute(a)) || 0; };
    if (n === 'path') return el.getAttribute('d') || '';
    if (n === 'rect') {
      var x = g('x'), y = g('y'), w = g('width'), h = g('height'), rx = g('rx'), ry = g('ry');
      if (!el.hasAttribute('ry')) ry = rx; if (!el.hasAttribute('rx')) rx = ry;
      rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
      if (w <= 0 || h <= 0) return '';
      if (!rx || !ry) return 'M' + x + ' ' + y + 'H' + (x + w) + 'V' + (y + h) + 'H' + x + 'Z';
      return 'M' + (x + rx) + ' ' + y + 'H' + (x + w - rx) + 'A' + rx + ' ' + ry + ' 0 0 1 ' + (x + w) + ' ' + (y + ry) +
        'V' + (y + h - ry) + 'A' + rx + ' ' + ry + ' 0 0 1 ' + (x + w - rx) + ' ' + (y + h) + 'H' + (x + rx) +
        'A' + rx + ' ' + ry + ' 0 0 1 ' + x + ' ' + (y + h - ry) + 'V' + (y + ry) + 'A' + rx + ' ' + ry + ' 0 0 1 ' + (x + rx) + ' ' + y + 'Z';
    }
    if (n === 'circle' || n === 'ellipse') {
      var cx = g('cx'), cy = g('cy'), r1 = n === 'circle' ? g('r') : g('rx'), r2 = n === 'circle' ? g('r') : g('ry');
      if (r1 <= 0 || r2 <= 0) return '';
      return 'M' + (cx + r1) + ' ' + cy + 'A' + r1 + ' ' + r2 + ' 0 0 1 ' + cx + ' ' + (cy + r2) + 'A' + r1 + ' ' + r2 + ' 0 0 1 ' + (cx - r1) + ' ' + cy +
        'A' + r1 + ' ' + r2 + ' 0 0 1 ' + cx + ' ' + (cy - r2) + 'A' + r1 + ' ' + r2 + ' 0 0 1 ' + (cx + r1) + ' ' + cy + 'Z';
    }
    if (n === 'polygon' || n === 'polyline') {
      var pts = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(parseFloat);
      if (pts.length < 4) return '';
      var d = 'M' + pts[0] + ' ' + pts[1];
      for (var k = 2; k + 1 < pts.length; k += 2) d += 'L' + pts[k] + ' ' + pts[k + 1];
      return d + (n === 'polygon' ? 'Z' : '');
    }
    if (n === 'line') return 'M' + g('x1') + ' ' + g('y1') + 'L' + g('x2') + ' ' + g('y2');
    return '';
  }

  function cubicBounds(x0, y0, s, acc) { // Kurve abtasten, genügt für die Begrenzung
    for (var t = 0; t <= 1.0001; t += 1 / 16) {
      var u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, e = t * t * t;
      var px = a * x0 + b * s[0] + c * s[2] + e * s[4], py = a * y0 + b * s[1] + c * s[3] + e * s[5];
      if (px < acc[0]) acc[0] = px; if (py < acc[1]) acc[1] = py;
      if (px > acc[2]) acc[2] = px; if (py > acc[3]) acc[3] = py;
    }
  }

  function svgToShape(svgText, doc) {
    doc = doc || document;
    var parsed = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    var src = parsed.querySelector('svg');
    if (!src || parsed.querySelector('parsererror')) throw new Error('Das ist kein gültiges SVG.');
    var host = doc.createElement('div');
    host.style.cssText = 'position:absolute;left:-10000px;top:0;width:10px;height:10px;overflow:hidden;visibility:hidden';
    var svg = doc.importNode(src, true);
    host.appendChild(svg); doc.body.appendChild(host);
    try {
      var rootM = svg.getScreenCTM(), inv = rootM ? rootM.inverse() : null;
      var els = svg.querySelectorAll('path,rect,circle,ellipse,polygon,polyline,line');
      var subs = [];
      Array.prototype.forEach.call(els, function (el) {
        if (el.closest('defs,clipPath,mask,pattern,symbol,marker')) return;
        var d = elementPathData(el);
        if (!d) return;
        var m = el.getScreenCTM && el.getScreenCTM();
        if (m && inv) m = inv.multiply(m);
        function T(px, py) { return m ? [m.a * px + m.c * py + m.e, m.b * px + m.d * py + m.f] : [px, py]; }
        parsePath(d).forEach(function (sp) {
          var st = T(sp.start[0], sp.start[1]);
          subs.push({ start: st, segs: sp.segs.map(function (s) {
            var c1 = T(s[0], s[1]), c2 = T(s[2], s[3]), e = T(s[4], s[5]);
            return [c1[0], c1[1], c2[0], c2[1], e[0], e[1]];
          }) });
        });
      });
      if (!subs.length) throw new Error('Keine Pfade im SVG gefunden. Text bitte vorher in Pfade umwandeln.');
      var acc = [Infinity, Infinity, -Infinity, -Infinity];
      subs.forEach(function (sp) {
        var x0 = sp.start[0], y0 = sp.start[1];
        if (x0 < acc[0]) acc[0] = x0; if (y0 < acc[1]) acc[1] = y0; if (x0 > acc[2]) acc[2] = x0; if (y0 > acc[3]) acc[3] = y0;
        sp.segs.forEach(function (s) { cubicBounds(x0, y0, s, acc); x0 = s[4]; y0 = s[5]; });
      });
      var w = acc[2] - acc[0], h = acc[3] - acc[1], mm = Math.max(w, h);
      if (!(mm > 0)) throw new Error('Die Form hat keine Fläche.');
      function N(px, py) { return [Math.round((px - acc[0]) / mm * 1e5) / 1e5, Math.round((py - acc[1]) / mm * 1e5) / 1e5]; }
      var subpaths = subs.map(function (sp) {
        var pts = [{ a: N(sp.start[0], sp.start[1]) }];
        pts[0].i = pts[0].a; pts[0].o = pts[0].a;
        sp.segs.forEach(function (s) {
          pts[pts.length - 1].o = N(s[0], s[1]);
          var a = N(s[4], s[5]);
          pts.push({ a: a, i: N(s[2], s[3]), o: a });
        });
        // Endpunkt = Startpunkt: zusammenlegen (die Form ist immer geschlossen)
        var last = pts[pts.length - 1];
        if (pts.length > 1 && Math.abs(last.a[0] - pts[0].a[0]) < 1e-4 && Math.abs(last.a[1] - pts[0].a[1]) < 1e-4) {
          pts[0].i = last.i; pts.pop();
        }
        return { pts: pts };
      }).filter(function (sp) { return sp.pts.length >= 2; });
      return { w: w / mm, h: h / mm, subpaths: subpaths };
    } finally { host.remove(); }
  }

  /* ---------- Farben aus Dateien ---------- */
  function hex2(v) { var s = Math.round(Math.max(0, Math.min(255, v))).toString(16); return s.length < 2 ? '0' + s : s; }
  function rgbHex(r, g, b) { return '#' + hex2(r) + hex2(g) + hex2(b); }
  function cmykToRgb(c) {
    var k = c[3] / 100;
    return [255 * (1 - c[0] / 100) * (1 - k), 255 * (1 - c[1] / 100) * (1 - k), 255 * (1 - c[2] / 100) * (1 - k)];
  }
  function labToRgb(L, a, b) {
    var fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
    function f(t) { return t > 0.206893 ? t * t * t : (t - 16 / 116) / 7.787; }
    var X = 0.95047 * f(fx), Y = f(fy), Z = 1.08883 * f(fz);
    var r = 3.2406 * X - 1.5372 * Y - 0.4986 * Z, g = -0.9689 * X + 1.8758 * Y + 0.0415 * Z, bl = 0.0557 * X - 0.2040 * Y + 1.0570 * Z;
    function gm(v) { v = v > 0.0031308 ? 1.055 * Math.pow(v, 1 / 2.4) - 0.055 : 12.92 * v; return v * 255; }
    return [gm(r), gm(g), gm(bl)];
  }

  /* Adobe Swatch Exchange (.ase), z. B. aus Illustrator: Farbfelder-Bedienfeld › Farbfeldbibliothek exportieren › ASE */
  function parseASE(buf) {
    var dv = new DataView(buf), p = 0, out = [];
    function u16() { var v = dv.getUint16(p); p += 2; return v; }
    function u32() { var v = dv.getUint32(p); p += 4; return v; }
    if (buf.byteLength < 12 || String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'ASEF') {
      throw new Error('Keine gültige ASE-Datei.');
    }
    p = 8;
    var n = u32();
    for (var b = 0; b < n && p + 6 <= buf.byteLength; b++) {
      var type = u16(), len = u32(), end = p + len;
      if (type === 0x0001) {
        var nl = u16(), name = '';
        for (var k = 0; k < nl; k++) { var ch = u16(); if (ch) name += String.fromCharCode(ch); }
        var model = String.fromCharCode(dv.getUint8(p), dv.getUint8(p + 1), dv.getUint8(p + 2), dv.getUint8(p + 3)).trim();
        p += 4;
        var cnt = { CMYK: 4, RGB: 3, LAB: 3, Gray: 1 }[model] || 0, v = [];
        for (var q = 0; q < cnt; q++) { v.push(dv.getFloat32(p)); p += 4; }
        var kind = u16(), col = null;
        if (model === 'CMYK') {
          var cm = v.map(function (x) { return Math.round(x * 1000) / 10; });
          var rr = cmykToRgb(cm);
          col = { name: name, hex: rgbHex(rr[0], rr[1], rr[2]), cmyk: cm };
        } else if (model === 'RGB') {
          col = { name: name, hex: rgbHex(v[0] * 255, v[1] * 255, v[2] * 255), cmyk: null };
        } else if (model === 'Gray') {
          col = { name: name, hex: rgbHex(v[0] * 255, v[0] * 255, v[0] * 255), cmyk: [0, 0, 0, Math.round((1 - v[0]) * 1000) / 10] };
        } else if (model === 'LAB') {
          var lr = labToRgb(v[0] * 100, v[1], v[2]);
          col = { name: name, hex: rgbHex(lr[0], lr[1], lr[2]), cmyk: null };
        }
        if (col) {
          if (kind === 1 && name) { col.spot = name; col.tint = 100; }
          if (!col.name) col.name = col.hex;
          out.push(col);
        }
      }
      p = end;
    }
    return out;
  }

  /* Füllfarben aus SVG-Code (z. B. in Illustrator kopierte Farbfelder-Rechtecke) */
  function colorsFromSVG(text) {
    var seen = {}, out = [];
    var re = /(?:fill|stop-color|stroke)\s*[:=]\s*["']?\s*(#[0-9a-f]{6}|#[0-9a-f]{3}|rgb\([^)]*\))/gi, m;
    while ((m = re.exec(text))) {
      var c = m[1].toLowerCase(), hex;
      if (c[0] === '#') hex = c.length === 4 ? '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3] : c;
      else { var v = c.match(/[\d.]+%?/g).map(function (x) { return /%$/.test(x) ? parseFloat(x) * 2.55 : parseFloat(x); }); hex = rgbHex(v[0], v[1], v[2]); }
      if (seen[hex]) continue;
      seen[hex] = 1;
      out.push({ name: hex, hex: hex, cmyk: null });
    }
    return out;
  }

  /* ---------- PDF ----------
     Vektor-PDF 1.4 mit exakten Farben: CMYK als DeviceCMYK, Volltonfarben als Separation (werden in
     Illustrator zu Volltonfarbfeldern), sonst RGB. Gleiche Formen und Reihenfolge wie toSVG. */
  function f(v) { var r = Math.round(v * 100) / 100; return (r === 0 ? 0 : r).toString(); }

  function pathOps(d) { // SVG-Pfaddaten -> PDF-Pfadoperatoren
    var o = [];
    parsePath(d).forEach(function (sp) {
      o.push(f(sp.start[0]) + ' ' + f(sp.start[1]) + ' m');
      var x = sp.start[0], y = sp.start[1];
      sp.segs.forEach(function (s) {
        if (s[0] === x && s[1] === y && s[2] === s[4] && s[3] === s[5]) o.push(f(s[4]) + ' ' + f(s[5]) + ' l');
        else o.push(f(s[0]) + ' ' + f(s[1]) + ' ' + f(s[2]) + ' ' + f(s[3]) + ' ' + f(s[4]) + ' ' + f(s[5]) + ' c');
        x = s[4]; y = s[5];
      });
      if (sp.closed) o.push('h');
    });
    return o.join('\n');
  }

  function pdfName(s) {
    return '/' + String(s).replace(/[^!-~]|[#()<>[\]{}/%]/g, function (c) {
      var code = c.charCodeAt(0);
      if (code > 255) return '_';
      return '#' + (code < 16 ? '0' : '') + code.toString(16);
    });
  }

  function hexRgb01(hex) {
    var h = String(hex).replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16) / 255; });
  }

  // Farbverwaltung: liefert für jede Farbe den Operator für Fläche bzw. Kontur
  function colorTable() {
    var spots = [], spotIdx = {};
    function op(c, stroke) {
      c = c || {};
      if (c.spot) {
        var key = c.spot;
        if (spotIdx[key] === undefined) {
          var t = (c.tint === undefined || c.tint === null ? 100 : +c.tint) / 100, alt;
          if (c.cmyk) alt = { space: 'DeviceCMYK', zero: '[0 0 0 0]', one: '[' + c.cmyk.map(function (x) { return f(x / 100); }).join(' ') + ']' };
          else {
            var rgb = hexRgb01(c.hex).map(function (x) { return t > 0 ? Math.max(0, Math.min(1, 1 - (1 - x) / t)) : x; });
            alt = { space: 'DeviceRGB', zero: '[1 1 1]', one: '[' + rgb.map(f).join(' ') + ']' };
          }
          spotIdx[key] = spots.length;
          spots.push({ name: c.spot, alt: alt });
        }
        var tint = (c.tint === undefined || c.tint === null ? 100 : +c.tint) / 100;
        return '/CS' + spotIdx[key] + (stroke ? ' CS ' : ' cs ') + f(tint) + (stroke ? ' SCN' : ' scn');
      }
      if (c.cmyk) return c.cmyk.map(function (x) { return f(x / 100); }).join(' ') + (stroke ? ' K' : ' k');
      return hexRgb01(c.hex).map(function (x) { return f(x); }).join(' ') + (stroke ? ' RG' : ' rg');
    }
    return { op: op, spots: spots };
  }

  function pdfContent(grid, shape, p, NG) {
    var ct = colorTable(), out = [];
    var W = grid.W, H = grid.H;
    var o = grid.over || 0; // Überstand: Seite ringsum größer (Beschnittzugabe), TrimBox = Rahmen
    out.push('1 0 0 -1 0 ' + f(H) + ' cm'); // y nach unten wie im SVG
    if (p.background) {
      out.push(ct.op(NG.normColor(p.bgColor)) + '\n' + f(-o) + ' ' + f(-o) + ' ' + f(W + 2 * o) + ' ' + f(H + 2 * o) + ' re f');
    }
    var rule = shape.subpaths.length > 1 ? 'f*' : 'f';
    if (grid.kind === 'paths') {
      grid.paths.forEach(function (pa) {
        var col = grid.colors[pa.ci];
        out.push('q');
        if (grid.stroke > 0) {
          out.push(ct.op(col, true) + '\n' + f(grid.stroke) + ' w 1 J 1 j\n' + pathOps(pa.d) + '\nS');
        } else {
          out.push(ct.op(col) + '\n' + pathOps(pa.d) + '\n' + (pa.rule === 'evenodd' ? 'f*' : 'f'));
        }
        out.push('Q');
      });
    } else if (NG.useField(grid, p)) {
      NG.mergedPaths(grid).forEach(function (d, ci) {
        if (!d) return;
        out.push('q\n' + ct.op(grid.colors[ci]) + '\n' + pathOps(d) + '\nf\nQ');
      });
    } else {
      // Form einmal zerlegen, pro Zelle nur verschieben und skalieren
      var unit = parsePath(NG.shapeToSvgPath(shape, 0, 0, 1));
      var cellOps = function (c) {
        var s = c.s, o = [];
        unit.forEach(function (sp) {
          o.push(f(c.x + sp.start[0] * s) + ' ' + f(c.y + sp.start[1] * s) + ' m');
          var px = sp.start[0], py = sp.start[1];
          sp.segs.forEach(function (g) {
            if (g[0] === px && g[1] === py && g[2] === g[4] && g[3] === g[5]) o.push(f(c.x + g[4] * s) + ' ' + f(c.y + g[5] * s) + ' l');
            else o.push(f(c.x + g[0] * s) + ' ' + f(c.y + g[1] * s) + ' ' + f(c.x + g[2] * s) + ' ' + f(c.y + g[3] * s) + ' ' + f(c.x + g[4] * s) + ' ' + f(c.y + g[5] * s) + ' c');
            px = g[4]; py = g[5];
          });
          if (sp.closed) o.push('h');
        });
        return o.join('\n');
      };
      if (NG.isGrouped(grid, p)) {
        var by = grid.colors.map(function () { return []; });
        grid.cells.forEach(function (c) { by[c.ci].push(c); });
        by.forEach(function (list, ci) {
          if (!list.length) return;
          out.push('q\n' + ct.op(grid.colors[ci]));
          // jede Form als eigener Pfad (in Illustrator einzeln auswählbar)
          list.forEach(function (c) { out.push(cellOps(c) + '\n' + rule); });
          out.push('Q');
        });
      } else {
        var last = -1;
        grid.cells.forEach(function (c) {
          if (c.ci !== last) { out.push(ct.op(grid.colors[c.ci])); last = c.ci; }
          out.push(cellOps(c) + '\n' + rule);
        });
      }
    }
    return { content: out.join('\n') + '\n', spots: ct.spots };
  }

  function pdfString(s) { // Textstring für das Info-Wörterbuch (UTF-16BE mit BOM)
    var h = 'FEFF';
    for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i).toString(16).toUpperCase(); h += ('0000' + c).slice(-4); }
    return '<' + h + '>';
  }

  function latin1Bytes(str) {
    var b = new Uint8Array(str.length);
    for (var i = 0; i < str.length; i++) b[i] = str.charCodeAt(i) & 255;
    return b;
  }

  function deflate(bytes) {
    if (typeof CompressionStream === 'undefined') return Promise.resolve(null);
    try {
      var cs = new CompressionStream('deflate');
      var stream = new Blob([bytes]).stream().pipeThrough(cs);
      return new Response(stream).arrayBuffer().then(function (ab) { return new Uint8Array(ab); }, function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }

  /* Liefert Promise<Uint8Array> mit der PDF-Datei */
  function toPDF(grid, shape, p, NG, title) {
    NG = NG || root.NIOgrid;
    var pc = pdfContent(grid, shape, p, NG);
    var raw = latin1Bytes(pc.content);
    return deflate(raw).then(function (z) {
      var parts = [], offsets = [], len = 0;
      function add(x) { var b = typeof x === 'string' ? latin1Bytes(x) : x; parts.push(b); len += b.length; }
      function obj(n, body) { offsets[n] = len; add(n + ' 0 obj\n'); body.forEach(add); add('\nendobj\n'); }
      add('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
      var cs = pc.spots.map(function (s, i) {
        return '/CS' + i + ' [/Separation ' + pdfName(s.name) + ' /' + s.alt.space +
          ' << /FunctionType 2 /Domain [0 1] /C0 ' + s.alt.zero + ' /C1 ' + s.alt.one + ' /N 1 >>]';
      }).join(' ');
      var W = f(grid.W), H = f(grid.H), o = grid.over || 0;
      var media = o > 0 ? f(-o) + ' ' + f(-o) + ' ' + f(grid.W + o) + ' ' + f(grid.H + o) : '0 0 ' + W + ' ' + H;
      obj(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
      obj(2, ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>']);
      obj(3, ['<< /Type /Page /Parent 2 0 R /MediaBox [' + media + '] /TrimBox [0 0 ' + W + ' ' + H + ']' +
        ' /Resources << ' + (cs ? '/ColorSpace << ' + cs + ' >> ' : '') + '>> /Contents 4 0 R >>']);
      var data = z || raw;
      obj(4, ['<< /Length ' + data.length + (z ? ' /Filter /FlateDecode' : '') + ' >>\nstream\n', data, '\nendstream']);
      obj(5, ['<< /Producer ' + pdfString('NIOgrid Web') + ' /Title ' + pdfString(title || 'NIOgrid') + ' >>']);
      var xref = len;
      var x = 'xref\n0 6\n0000000000 65535 f \n';
      for (var n = 1; n <= 5; n++) x += ('0000000000' + offsets[n]).slice(-10) + ' 00000 n \n';
      add(x + 'trailer\n<< /Size 6 /Root 1 0 R /Info 5 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
      var outB = new Uint8Array(len), o = 0;
      parts.forEach(function (b) { outB.set(b, o); o += b.length; });
      return outB;
    });
  }

  var api = {
    parsePath: parsePath,
    svgToShape: svgToShape,
    parseASE: parseASE,
    colorsFromSVG: colorsFromSVG,
    toPDF: toPDF,
    pdfContent: pdfContent
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NIOgridWeb = api;
})(this);
