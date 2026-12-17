/*
 * NIOgrid – Illustrator-Seite (ExtendScript)
 * Wird vom Panel über evalScript aufgerufen.
 */

var NG_LIVE_NAME = 'NIOgrid (Live)';
var NG_NAME = 'NIOgrid';
var NG_READABLE = { jpg: 1, jpeg: 1, png: 1, gif: 1, webp: 1, bmp: 1 };

function ngJSON(v) {
    var t = typeof v;
    if (v === null || v === undefined) return 'null';
    if (t === 'number') return isFinite(v) ? String(v) : 'null';
    if (t === 'boolean') return v ? 'true' : 'false';
    if (t === 'string') {
        return '"' + v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t') + '"';
    }
    if (v instanceof Array) {
        var a = [];
        for (var i = 0; i < v.length; i++) a.push(ngJSON(v[i]));
        return '[' + a.join(',') + ']';
    }
    var o = [];
    for (var k in v) if (v.hasOwnProperty(k)) o.push(ngJSON(k) + ':' + ngJSON(v[k]));
    return '{' + o.join(',') + '}';
}

function ngOk(data) { return ngJSON({ ok: true, data: data }); }
function ngErr(msg) { return ngJSON({ ok: false, error: String(msg) }); }
function ngErrLine(e) { return ngErr(e + (e.line ? ' (Zeile ' + e.line + ')' : '')); }

function ngBounds(b) {
    return { left: b[0], top: b[1], width: b[2] - b[0], height: b[1] - b[3] };
}

/* Farbmodus des aktiven Dokuments */
function ngDocInfo() {
    try {
        if (app.documents.length === 0) return ngOk({ hasDoc: false, space: 'CMYK' });
        var d = app.activeDocument;
        return ngOk({ hasDoc: true, space: d.documentColorSpace === DocumentColorSpace.RGB ? 'RGB' : 'CMYK', name: d.name });
    } catch (e) { return ngErr(e); }
}

/* Ziel-Rechteck: ausgewähltes Objekt oder aktive Zeichenfläche (Dokumentkoordinaten, y nach oben) */
function ngGetTarget() {
    var oldCS = app.coordinateSystem;
    try {
        if (app.documents.length === 0) return ngErr('Kein Dokument geöffnet.');
        app.coordinateSystem = CoordinateSystem.DOCUMENTCOORDINATESYSTEM;
        var doc = app.activeDocument, r;
        if (doc.selection && doc.selection.length > 0) {
            r = ngBounds(ngSelectionBounds(doc.selection)); r.source = 'selection';
        } else {
            r = ngBounds(doc.artboards[doc.artboards.getActiveArtboardIndex()].artboardRect); r.source = 'artboard';
        }
        app.coordinateSystem = oldCS;
        return ngOk(r);
    } catch (e) { app.coordinateSystem = oldCS; return ngErr(e); }
}

/* ---------- Bild / Grafik aus der Auswahl ---------- */

function ngFindImage(item) {
    if (item.typename === 'PlacedItem' || item.typename === 'RasterItem') return item;
    if (item.typename === 'GroupItem') {
        for (var i = 0; i < item.pageItems.length; i++) {
            var f = ngFindImage(item.pageItems[i]);
            if (f) return f;
        }
    }
    return null;
}

function ngLinkedFile(item) {
    try {
        var f = item.file;
        if (f && f.exists) return f;
    } catch (e) { /* eingebettet: kein Dateizugriff */ }
    return null;
}

/* Sichtbare Fläche: bei Schnittmasken die Maske, sonst die Objektgrenzen */
function ngShownBounds(item) {
    if (item.typename === 'GroupItem' && item.clipped) {
        for (var i = 0; i < item.pageItems.length; i++) {
            var it = item.pageItems[i];
            if (it.typename === 'PathItem' && it.clipping) return it.geometricBounds;
            if (it.typename === 'CompoundPathItem' && it.pathItems.length && it.pathItems[0].clipping) return it.geometricBounds;
        }
    }
    return item.geometricBounds;
}

function ngSelectionBounds(items) {
    var l = Infinity, t = -Infinity, r = -Infinity, b = Infinity;
    for (var i = 0; i < items.length; i++) {
        var gb = ngShownBounds(items[i]);
        if (gb[0] < l) l = gb[0];
        if (gb[1] > t) t = gb[1];
        if (gb[2] > r) r = gb[2];
        if (gb[3] < b) b = gb[3];
    }
    return [l, t, r, b];
}

/* Objekte in ein temporäres Dokument kopieren und als PNG exportieren
   (eingebettete Bilder, PSD, Masken, Verläufe, beliebige Grafik) */
function ngExportPNG(items) {
    var src = app.activeDocument;
    var vb = ngSelectionBounds(items);
    var w = vb[2] - vb[0], h = vb[1] - vb[3];
    if (w <= 0 || h <= 0) throw new Error('Die Auswahl hat keine Fläche.');
    var tmp = app.documents.add(src.documentColorSpace, Math.max(1, w), Math.max(1, h));
    try {
        var dups = [];
        for (var i = items.length - 1; i >= 0; i--) dups.push(items[i].duplicate(tmp.layers[0], ElementPlacement.PLACEATBEGINNING));
        tmp.artboards[0].artboardRect = ngSelectionBounds(dups);
        var opts = new ExportOptionsPNG24();
        opts.artBoardClipping = true;
        opts.antiAliasing = true;
        opts.transparency = true;
        var scale = Math.max(10, Math.min(776, 1600 / Math.max(w, h) * 100)); // ca. 1600 px an der langen Seite
        opts.horizontalScale = scale;
        opts.verticalScale = scale;
        var out = new File(Folder.temp + '/niogrid_bild_' + (new Date().getTime()) + '.png');
        tmp.exportFile(out, ExportType.PNG24, opts);
        return out;
    } finally {
        tmp.close(SaveOptions.DONOTSAVECHANGES);
        src.activate();
    }
}

function ngGetSelectedImage() {
    var oldCS = app.coordinateSystem;
    try {
        if (app.documents.length === 0) return ngErr('Kein Dokument geöffnet.');
        app.coordinateSystem = CoordinateSystem.DOCUMENTCOORDINATESYSTEM;
        var doc = app.activeDocument;
        var sel = [];
        if (doc.selection) for (var s = 0; s < doc.selection.length; s++) {
            var it = doc.selection[s];
            if (it.name !== NG_LIVE_NAME && it.name !== NG_NAME) sel.push(it); // eigene Raster nicht mitnehmen
        }
        if (sel.length === 0) { app.coordinateSystem = oldCS; return ngErr('Bitte zuerst ein Bild, einen Verlauf oder eine Grafik auswählen.'); }
        var top = sel[0];
        var img = sel.length === 1 ? ngFindImage(top) : null;
        var file = img ? ngLinkedFile(img) : null;
        var ext = file ? String(file.name.split('.').pop()).toLowerCase() : '';
        var bounds = ngBounds(ngSelectionBounds(sel));
        var result;
        if (file && img === top && NG_READABLE[ext]) {
            // einfaches verknüpftes Bild: Originaldatei lesen
            result = { path: file.fsName, temp: false, bounds: bounds, name: decodeURI(file.name) };
        } else {
            var name = file ? decodeURI(file.name) : (img ? 'Bild aus Illustrator' : 'Grafik / Verlauf aus Illustrator');
            result = { path: ngExportPNG(sel).fsName, temp: true, bounds: bounds, name: name };
        }
        app.coordinateSystem = oldCS;
        return ngOk(result);
    } catch (e) {
        try { app.coordinateSystem = oldCS; } catch (e2) {}
        return ngErrLine(e);
    }
}

/* ---------- Eigene Form aus der Auswahl ---------- */

function ngCollectPaths(item, out) {
    switch (item.typename) {
        case 'PathItem':
            if (item.pathPoints.length > 1) out.push(item);
            break;
        case 'CompoundPathItem':
            for (var i = 0; i < item.pathItems.length; i++) ngCollectPaths(item.pathItems[i], out);
            break;
        case 'GroupItem':
            for (var j = 0; j < item.pageItems.length; j++) ngCollectPaths(item.pageItems[j], out);
            break;
    }
}

function ngGetSelectedShape() {
    var oldCS = app.coordinateSystem;
    try {
        if (app.documents.length === 0) return ngErr('Kein Dokument geöffnet.');
        app.coordinateSystem = CoordinateSystem.DOCUMENTCOORDINATESYSTEM;
        var sel = app.activeDocument.selection;
        if (!sel || sel.length === 0) { app.coordinateSystem = oldCS; return ngErr('Bitte zuerst eine Form auswählen.'); }
        var paths = [];
        var l = Infinity, t = -Infinity, r = -Infinity, btm = Infinity;
        for (var s = 0; s < sel.length; s++) {
            ngCollectPaths(sel[s], paths);
            var gb = sel[s].geometricBounds;
            if (gb[0] < l) l = gb[0];
            if (gb[1] > t) t = gb[1];
            if (gb[2] > r) r = gb[2];
            if (gb[3] < btm) btm = gb[3];
        }
        app.coordinateSystem = oldCS;
        if (paths.length === 0) return ngErr('Keine Pfade gefunden. Text bitte vorher in Pfade umwandeln.');
        var w = r - l, h = t - btm;
        var m = Math.max(w, h);
        if (m <= 0) return ngErr('Die Form hat keine Fläche.');
        function nx(x) { return Math.round((x - l) / m * 100000) / 100000; }
        function ny(y) { return Math.round((t - y) / m * 100000) / 100000; }
        var subpaths = [];
        for (var p = 0; p < paths.length; p++) {
            var pts = [];
            var pp = paths[p].pathPoints;
            for (var k = 0; k < pp.length; k++) {
                var a = pp[k].anchor, ld = pp[k].leftDirection, rd = pp[k].rightDirection;
                pts.push({ a: [nx(a[0]), ny(a[1])], i: [nx(ld[0]), ny(ld[1])], o: [nx(rd[0]), ny(rd[1])] });
            }
            subpaths.push({ pts: pts });
        }
        return ngOk({ w: w / m, h: h / m, subpaths: subpaths });
    } catch (e) {
        try { app.coordinateSystem = oldCS; } catch (e2) {}
        return ngErr(e);
    }
}

/* ---------- Farben ---------- */

function ngToRGB(cmyk) {
    var r = app.convertSampleColor(ImageColorSpace.CMYK, cmyk, ImageColorSpace.RGB, ColorConvertPurpose.defaultpurpose);
    return [Math.round(r[0]), Math.round(r[1]), Math.round(r[2])];
}
function ngToCMYK(rgb) {
    var r = app.convertSampleColor(ImageColorSpace.RGB, rgb, ImageColorSpace.CMYK, ColorConvertPurpose.defaultpurpose);
    return [Math.round(r[0]), Math.round(r[1]), Math.round(r[2]), Math.round(r[3])];
}

/* Liste umrechnen (mit den Farbeinstellungen von Illustrator):
   items = [{cmyk:[..]} | {rgb:[..]}] -> [{rgb, cmyk}] */
function ngConvertColors(items) {
    try {
        var out = [];
        for (var i = 0; i < items.length; i++) {
            var it = items[i];
            if (it.cmyk) out.push({ rgb: ngToRGB(it.cmyk), cmyk: it.cmyk });
            else out.push({ rgb: it.rgb, cmyk: ngToCMYK(it.rgb) });
        }
        return ngOk(out);
    } catch (e) { return ngErr(e); }
}

/* Illustrator-Farbe -> Panel-Farbe */
function ngColorOut(c, name) {
    if (!c) return null;
    switch (c.typename) {
        case 'CMYKColor':
            var cm = [c.cyan, c.magenta, c.yellow, c.black];
            return { name: name || null, cmyk: cm, rgb: ngToRGB(cm) };
        case 'RGBColor':
            return { name: name || null, rgb: [c.red, c.green, c.blue], cmyk: null };
        case 'GrayColor':
            var g = [0, 0, 0, c.gray];
            return { name: name || null, cmyk: g, rgb: ngToRGB(g) };
        case 'SpotColor':
            var base = ngColorOut(c.spot.color, null);
            if (!base) return null;
            var t = c.tint / 100;
            var disp = base.cmyk ? ngToRGB([base.cmyk[0] * t, base.cmyk[1] * t, base.cmyk[2] * t, base.cmyk[3] * t])
                : [255 - (255 - base.rgb[0]) * t, 255 - (255 - base.rgb[1]) * t, 255 - (255 - base.rgb[2]) * t];
            return { name: name || c.spot.name, spot: c.spot.name, tint: c.tint, cmyk: base.cmyk, rgb: disp };
        default:
            return null; // Verlauf, Muster, keine Farbe
    }
}

/* Ausgewählte Farbfelder (Farbfelder-Bedienfeld) und aktuelle Flächenfarbe (Farbe-Bedienfeld) */
function ngGetIllustratorColors() {
    try {
        if (app.documents.length === 0) return ngErr('Kein Dokument geöffnet.');
        var doc = app.activeDocument;
        var sw = [], skipped = 0;
        try {
            var sel = doc.swatches.getSelected();
            for (var i = 0; i < sel.length; i++) {
                var c = ngColorOut(sel[i].color, sel[i].name);
                if (c) sw.push(c); else skipped++;
            }
        } catch (e1) { /* ältere Versionen */ }
        var fill = null;
        try { fill = ngColorOut(doc.defaultFillColor, null); } catch (e2) {}
        return ngOk({ swatches: sw, skipped: skipped, fill: fill });
    } catch (e) { return ngErr(e); }
}

function ngMakeColor(doc, col) {
    if (col.spot) {
        try {
            var sp = doc.spots.getByName(col.spot);
            var sc = new SpotColor();
            sc.spot = sp;
            sc.tint = col.tint === undefined || col.tint === null ? 100 : col.tint;
            return sc;
        } catch (e) { /* Volltonfarbe fehlt im Dokument: Prozessfarbe verwenden */ }
    }
    if (col.cmyk) {
        var c = new CMYKColor();
        var t = col.spot && col.tint !== undefined && col.tint !== null ? col.tint / 100 : 1;
        c.cyan = col.cmyk[0] * t; c.magenta = col.cmyk[1] * t; c.yellow = col.cmyk[2] * t; c.black = col.cmyk[3] * t;
        return c; // in RGB-Dokumenten rechnet Illustrator selbst um
    }
    var rgb = new RGBColor();
    rgb.red = col.rgb[0]; rgb.green = col.rgb[1]; rgb.blue = col.rgb[2];
    return rgb;
}

/* ---------- Live-Gruppe ---------- */

function ngFindLive(doc) {
    try { return doc.groupItems.getByName(NG_LIVE_NAME); } catch (e) { return null; }
}

function ngFindChild(group, name) {
    for (var i = 0; i < group.pageItems.length; i++) if (group.pageItems[i].name === name) return group.pageItems[i];
    return null;
}

/* Überlappende Formen je Farbgruppe zu einer Fläche vereinen (Pathfinder „Vereinen“) */
function ngUnite(doc, root) {
    var groups = [];
    for (var i = 0; i < root.groupItems.length; i++) groups.push(root.groupItems[i]);
    var n = 0;
    for (var g = 0; g < groups.length; g++) {
        var grp = groups[g];
        if (grp.pageItems.length < 2) continue;
        var name = grp.name;
        doc.selection = null;
        grp.selected = true;
        app.executeMenuCommand('Live Pathfinder Add');
        app.executeMenuCommand('expandStyle');
        if (!doc.selection.length) continue;
        var res = doc.selection[0];
        // Ergebnis nicht als Gruppe, sondern als ein einziger (zusammengesetzter) Pfad
        if (res.typename === 'GroupItem') {
            if (res.pageItems.length > 1) {
                app.executeMenuCommand('compoundPath');
                if (doc.selection.length) res = doc.selection[0];
            }
            if (res.typename === 'GroupItem' && res.pageItems.length === 1) {
                var only = res.pageItems[0];
                only.move(res, ElementPlacement.PLACEBEFORE);
                res.remove();
                res = only;
            }
        }
        res.name = name; n++;
    }
    doc.selection = null;
    return n;
}

/* Live-Gruppe behalten: umbenennen, auf Wunsch vereinen */
/* ---------- Einstellungen pro Raster ----------
   Jedes gezeichnete Raster trägt seine Einstellungen als Tag „NIOgrid“ (JSON mit id). */
var NG_TAG = 'NIOgrid';
function ngGetMeta(item) {
    try {
        for (var i = 0; i < item.tags.length; i++) if (item.tags[i].name === NG_TAG) return item.tags[i].value;
    } catch (e) {}
    return null;
}
function ngSetMeta(item, json) {
    for (var i = item.tags.length - 1; i >= 0; i--) if (item.tags[i].name === NG_TAG) item.tags[i].remove();
    var t = item.tags.add();
    t.name = NG_TAG;
    t.value = json;
}
function ngMetaId(json) {
    var m = /"id"\s*:\s*"([^"]+)"/.exec(json || '');
    return m ? m[1] : null;
}
function ngFindById(doc, id) {
    for (var i = 0; i < doc.groupItems.length; i++) {
        var g = doc.groupItems[i];
        if (g.name.indexOf(NG_NAME) !== 0) continue;
        if (ngMetaId(ngGetMeta(g)) === id) return g;
    }
    return null;
}
function ngMetaBounds(json) { // ohne eval: nur die vier Zahlen von "bounds" lesen
    var m = /"bounds"\s*:\s*\{([^}]*)\}/.exec(json || '');
    if (!m) return null;
    var r = {}, keys = ['left', 'top', 'width', 'height'];
    for (var i = 0; i < keys.length; i++) {
        var k = new RegExp('"' + keys[i] + '"\\s*:\\s*(-?[0-9.eE+-]+)').exec(m[1]);
        if (!k) return null;
        r[keys[i]] = parseFloat(k[1]);
    }
    return r;
}
function ngNear(a, b) {
    return Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1 &&
        Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1;
}
/* Welches NIOgrid-Raster ist ausgewählt? Das Raster selbst, etwas darin oder das Bild darunter.
   cur = id, die das Panel schon anzeigt (dann nur „gleich“ zurückgeben). */
function ngSelRaster(cur) {
    var oldCS = app.coordinateSystem;
    try {
        if (app.documents.length === 0) return ngOk(null);
        var doc = app.activeDocument, sel = doc.selection;
        if (!sel || !sel.length || sel.typename === 'TextRange') return ngOk(null);
        var it = sel[0], found = null, meta = null, x = it;
        while (x && x.typename !== 'Layer' && x.typename !== 'Document') {
            if (x.typename === 'GroupItem' && x.name.indexOf(NG_NAME) === 0) {
                var m = ngGetMeta(x);
                if (m) { found = x; meta = m; }
            }
            x = x.parent;
        }
        if (!found && sel.length === 1 && (it.typename === 'PlacedItem' || it.typename === 'RasterItem')) {
            // Bild angeklickt: das Raster mit derselben Stelle suchen
            app.coordinateSystem = CoordinateSystem.DOCUMENTCOORDINATESYSTEM;
            var b = ngBounds(ngSelectionBounds([it]));
            for (var i = 0; i < doc.groupItems.length && !found; i++) {
                var g = doc.groupItems[i];
                if (g.name.indexOf(NG_NAME) !== 0 || g.hidden) continue;
                var mm = ngGetMeta(g);
                if (!mm) continue;
                var src = ngMetaBounds(mm);
                if (src && ngNear(src, b)) { found = g; meta = mm; }
            }
            app.coordinateSystem = oldCS;
        }
        if (!found) return ngOk(null);
        var id = ngMetaId(meta);
        if (id === cur) return ngOk({ id: id, same: true });
        return ngOk({ id: id, meta: meta, live: found.name === NG_LIVE_NAME });
    } catch (e) {
        try { app.coordinateSystem = oldCS; } catch (e2) {}
        return ngOk(null);
    }
}

/* Bildzwischenspeicher aufräumen: Bilder löschen, die älter als maxDays sind
   und von keinem Raster in einem geöffneten Dokument benutzt werden. */
function ngCleanCache(dirPath, maxDays) {
    try {
        var dir = new Folder(dirPath);
        if (!dir.exists) return ngOk({ removed: 0, kept: 0 });
        var used = {};
        for (var d = 0; d < app.documents.length; d++) {
            var gi = app.documents[d].groupItems;
            for (var i = 0; i < gi.length; i++) {
                if (gi[i].name.indexOf(NG_NAME) !== 0) continue;
                var m = /"image"\s*:\s*"([^"]+)"/.exec(ngGetMeta(gi[i]) || '');
                if (m) used[m[1].replace(/^.*\//, '')] = 1;
            }
        }
        var limit = new Date().getTime() - maxDays * 86400000;
        var files = dir.getFiles(), removed = 0, kept = 0;
        for (var f = 0; f < files.length; f++) {
            var file = files[f];
            if (!(file instanceof File) || !/^ng[0-9a-z]+\.(png|jpg)$/i.test(file.name)) continue;
            var name = decodeURI(file.name);
            if (used[name] || !file.modified || file.modified.getTime() > limit) { kept++; continue; }
            if (file.remove()) removed++; else kept++;
        }
        return ngOk({ removed: removed, kept: kept });
    } catch (e) {
        return ngErrLine(e);
    }
}

/* Ältere NIOgrid-Raster an derselben Stelle ausblenden, solange Live läuft.
   Sie werden markiert und beim Verwerfen wieder eingeblendet. */
var NG_HIDDEN_NOTE = 'niogrid-ausgeblendet-durch-live';
function ngHideOlder(doc, g) {
    var n = 0, b = g.geometricBounds; // [l, t, r, b]
    var area = function (q) { return Math.max(0, q[2] - q[0]) * Math.max(0, q[1] - q[3]); };
    for (var i = doc.groupItems.length - 1; i >= 0; i--) {
        var it = doc.groupItems[i];
        if (it === g || it.name !== NG_NAME || it.hidden) continue;
        try {
            var c = it.geometricBounds;
            var ix = [Math.max(b[0], c[0]), Math.min(b[1], c[1]), Math.min(b[2], c[2]), Math.max(b[3], c[3])];
            if (ix[2] <= ix[0] || ix[1] <= ix[3]) continue;
            if (area(ix) < 0.5 * Math.min(area(b), area(c))) continue; // nur deutlich überlappende
            it.hidden = true;
            it.note = NG_HIDDEN_NOTE;
            n++;
        } catch (e) { /* gesperrt o. ä.: in Ruhe lassen */ }
    }
    return n;
}
function ngRestoreHidden(doc, show) {
    var n = 0;
    for (var i = doc.groupItems.length - 1; i >= 0; i--) {
        var it = doc.groupItems[i];
        try {
            if (it.note !== NG_HIDDEN_NOTE) continue;
            if (show) it.hidden = false;
            it.note = '';
            n++;
        } catch (e) {}
    }
    return n;
}

function ngLiveFinish(unite) {
    try {
        if (app.documents.length === 0) return ngOk({ kept: false });
        var doc = app.activeDocument;
        var g = ngFindLive(doc);
        if (!g) return ngOk({ kept: false });
        g.name = NG_NAME;
        ngRestoreHidden(doc, false); // ältere Raster bleiben ausgeblendet, Markierung weg
        if (unite) ngUnite(doc, g);
        doc.selection = null;
        g.selected = true;
        return ngOk({ kept: true });
    } catch (e) { return ngErrLine(e); }
}

/* Live-Gruppe verwerfen */
function ngLiveDiscard() {
    try {
        if (app.documents.length === 0) return ngOk({ removed: false });
        var doc = app.activeDocument;
        var g = ngFindLive(doc);
        if (g) g.remove();
        var shown = ngRestoreHidden(doc, true);
        return ngOk({ removed: !!g, shown: shown });
    } catch (e) { return ngErr(e); }
}

/* ---------- Zeichnen ---------- */

function ngArtboardFit(doc, W, H) {
    var ab = doc.artboards[doc.artboards.getActiveArtboardIndex()].artboardRect;
    var abW = ab[2] - ab[0], abH = ab[1] - ab[3];
    var f = Math.min(abW / W, abH / H);
    return { left: ab[0] + (abW - W * f) / 2, top: ab[1] - (abH - H * f) / 2, width: W * f };
}

/* Konturlinien: alle Pfade (auch in zusammengesetzten Pfaden) nur als Linie färben */
function ngStrokeAll(item, col, w) {
    var t = item.typename;
    if (t === 'PathItem') {
        item.filled = false; item.stroked = true;
        item.strokeColor = col; item.strokeWidth = w;
        item.strokeCap = StrokeCap.ROUNDENDCAP; item.strokeJoin = StrokeJoin.ROUNDENDJOIN;
    } else if (t === 'CompoundPathItem') {
        for (var i = 0; i < item.pathItems.length; i++) ngStrokeAll(item.pathItems[i], col, w);
    } else if (t === 'GroupItem') {
        for (var j = 0; j < item.pageItems.length; j++) ngStrokeAll(item.pageItems[j], col, w);
    }
}

/*
 * Raster als SVG importieren, an die Zielposition setzen und exakt umfärben.
 * o = { svg, W, H, target, live, colors:[{name,rgb,cmyk,spot,tint}], bg:{...}|null,
 *       grouped: bool, unite: bool, stroke: Linienstärke in SVG-Einheiten oder 0,
 *       flat: Streifen – Pfade in Zeichenreihenfolge, jede Farbe exakt setzen }
 * Gruppen im SVG heißen „ng-c<Index>“, Pfade ohne Gruppen „ng<Index>_…“.
 */
function ngPlace(o) {
    var oldCS = app.coordinateSystem;
    var g = null, old = null;
    try {
        if (app.documents.length === 0) return ngErr('Kein Dokument geöffnet.');
        var doc = app.activeDocument;
        app.coordinateSystem = CoordinateSystem.DOCUMENTCOORDINATESYSTEM;

        var f = new File(Folder.temp + '/niogrid_' + (new Date().getTime()) + '.svg');
        f.encoding = 'UTF-8';
        f.open('w'); f.write(o.svg); f.close();

        // ersetzen: ein bestimmtes, früher gezeichnetes Raster oder die Live-Gruppe
        old = o.replaceId ? ngFindById(doc, o.replaceId) : (o.live ? ngFindLive(doc) : null);
        var oldName = old ? old.name : null;
        var layer = old ? old.layer : doc.activeLayer;
        if (layer.locked || !layer.visible) { layer = doc.layers.add(); layer.name = NG_NAME; }
        g = layer.groupItems.createFromFile(f);
        try { f.remove(); } catch (e0) {}
        // Illustrator packt den Import in eine zusätzliche Gruppe: auspacken
        while (g.pageItems.length === 1 && g.pageItems[0].typename === 'GroupItem') {
            var inner = g.pageItems[0];
            inner.move(g, ElementPlacement.PLACEBEFORE);
            g.remove();
            g = inner;
        }
        g.name = o.live ? NG_LIVE_NAME : (o.replaceId && oldName ? oldName : NG_NAME);
        if (o.meta) ngSetMeta(g, o.meta);

        // Position und Größe (der unsichtbare Rahmen gibt die volle Fläche vor)
        var tgt = o.target || ngArtboardFit(doc, o.W, o.H);
        var ratio = g.height / g.width, scale = tgt.width / o.W;
        var frame = ngFindChild(g, 'ng-rahmen');
        if (frame) { // nach dem Rahmen ausrichten: Inhalt darf über den Rahmen hinausragen (Streifen ohne Beschnitt)
            var fb = frame.geometricBounds, k = tgt.width / (fb[2] - fb[0]);
            var gw = g.width * k, gh = g.height * k;
            g.width = gw; g.height = gh;
            fb = frame.geometricBounds;
            g.position = [g.position[0] + (tgt.left - fb[0]), g.position[1] + (tgt.top - fb[1])];
            frame.remove();
        } else {
            g.width = tgt.width;
            g.height = tgt.width * ratio;
            g.position = [tgt.left, tgt.top];
        }

        // Exakte Farben (CMYK / Volltonfarben) setzen und Gruppen benennen
        var cols = o.colors, i;
        if (o.grouped) {
            for (i = 0; i < cols.length; i++) {
                var gr = ngFindChild(g, 'ng-c' + i);
                if (!gr) continue;
                if (o.stroke) { // Konturlinien: Linienfarbe und -stärke, passend zur Größe im Dokument
                    ngStrokeAll(gr, ngMakeColor(doc, cols[i]), o.stroke * scale);
                } else { // immer exakt setzen: der SVG-Import verfälscht auch RGB-Werte (Farbmanagement)
                    doc.selection = null;
                    gr.selected = true;
                    doc.defaultFillColor = ngMakeColor(doc, cols[i]); // färbt die ganze Gruppe in einem Schritt
                    app.redraw(); // nötig: sonst verliert Illustrator 2027 danach das aktive Dokument
                }
                gr.name = cols[i].name;
            }
        } else {
            var made = [], need = false;
            for (i = 0; i < cols.length; i++) {
                made.push(cols.length <= 24 || o.flat || cols[i].cmyk || cols[i].spot ? ngMakeColor(doc, cols[i]) : null);
                if (made[i]) need = true;
            }
            if (need) {
                for (i = 0; i < g.pathItems.length; i++) {
                    var p = g.pathItems[i];
                    var m = /^ng(\d+)[_ ]/.exec(p.name);
                    if (m && made[+m[1]]) p.fillColor = made[+m[1]];
                }
            }
        }
        if (o.bg) {
            var bgItem = ngFindChild(g, 'Hintergrund');
            if (bgItem) bgItem.fillColor = ngMakeColor(doc, o.bg);
        }
        doc.selection = null;

        if (o.unite && !o.live) ngUnite(doc, g);

        // Live: an die Stelle der alten Live-Gruppe setzen
        if (old) {
            try { g.move(old, ElementPlacement.PLACEBEFORE); } catch (e1) {}
            try { old.remove(); } catch (e2) {}
        }
        var hid = o.live ? ngHideOlder(doc, g) : 0;
        if (!o.live) { doc.selection = null; g.selected = true; }
        app.coordinateSystem = oldCS;
        app.redraw();
        return ngOk({ done: true, hidden: hid });
    } catch (e) {
        try { if (g) g.remove(); } catch (e3) {}
        try { app.coordinateSystem = oldCS; } catch (e4) {}
        return ngErrLine(e);
    }
}
