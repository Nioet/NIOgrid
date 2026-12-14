// Baut die Browser-App als eine einzige HTML-Datei (ohne Installation, auch offline per Doppelklick).
// Aufruf: node tools/build-web.js  ->  web/NIOgrid.html
'use strict';
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const read = (f) => fs.readFileSync(path.join(root, f.replace(/\?.*$/, '')), 'utf8');
html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (m, f) => '<style>\n' + read(f) + '\n</style>');
html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, f) => '<script>\n' + read(f).replace(/<\/script/gi, '<\\/script') + '\n</script>');
html = html.replace('<title>NIOgrid</title>', '<title>NIOgrid</title>\n  <meta name="description" content="NIOgrid im Browser: Bilder in Vektorraster aus Formen umwandeln">');
fs.mkdirSync(path.join(root, 'web'), { recursive: true });
fs.writeFileSync(path.join(root, 'web', 'NIOgrid.html'), html);
console.log('web/NIOgrid.html', Math.round(html.length / 1024) + ' KB');
