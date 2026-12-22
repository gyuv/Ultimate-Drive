'use strict';
const esbuild = require('esbuild');
const path = require('path');
const fs = require('fs');

const root = path.resolve(__dirname, '../..');
const outDir = path.join(root, 'mobile', 'www');
fs.mkdirSync(outDir, { recursive: true });

// Copy renderer UI + assets into mobile/www/
for (const f of ['index.html', 'style.css', 'app.js', 'files.js', 'ui.js', 'theme.js', 'fs-client.js', 'manifest.webmanifest']) {
  fs.copyFileSync(path.join(root, 'renderer', f), path.join(outDir, f));
}
fs.copyFileSync(path.join(__dirname, 'guide.js'), path.join(outDir, 'guide.js'));
fs.mkdirSync(path.join(outDir, 'assets'), { recursive: true });
for (const f of ['icon.png', 'icon-192.png', 'icon-512.png']) {
  const src = path.join(root, 'assets', f);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(outDir, 'assets', f));
}

// Configure mobile/www/index.html for standalone Telegram WebSocket + media previews + mobile guide
let html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
html = html.replace(
  /<meta http-equiv="Content-Security-Policy"[^>]*>/,
  '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; connect-src \'self\' https: wss:; img-src \'self\' data: blob:; media-src \'self\' blob:; frame-src \'self\' blob:; style-src \'self\' \'unsafe-inline\'; script-src \'self\'">'
);
html = html.replaceAll('../assets/', 'assets/');
html = html.replace('<script src="web-api.js"></script>', '<script src="standalone.js"></script>');
html = html.replace('</body>', '<script src="guide.js"></script>\n</body>');
fs.writeFileSync(path.join(outDir, 'index.html'), html);

// GitHub Pages serves the app under /<repo>/: every manifest path must be relative, or an
// installed home-screen app opens the domain root (404).
const man = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.webmanifest'), 'utf8'));
man.start_url = './'; man.scope = './'; man.id = './';
man.icons = man.icons.map((i) => ({ ...i, src: i.src.replace(/^\//, '') }));
fs.writeFileSync(path.join(outDir, 'manifest.webmanifest'), JSON.stringify(man, null, 2));

const nm = path.join(__dirname, 'node_modules');
const emptyShim = path.join(__dirname, 'empty-shim.js');
fs.writeFileSync(emptyShim, 'module.exports = {};\n');

esbuild.build({
  entryPoints: [path.join(__dirname, 'bridge.js')],
  bundle: true,
  minify: true,
  platform: 'browser',
  format: 'iife',
  outfile: path.join(outDir, 'standalone.js'),
  nodePaths: [path.join(root, 'node_modules'), nm],
  define: {
    global: 'globalThis',
    'process.env.NODE_ENV': '"production"',
  },
  inject: [path.join(__dirname, 'polyfills.js')],
  alias: {
    buffer: path.join(nm, 'buffer'),
    crypto: path.join(nm, 'crypto-browserify'),
    events: path.join(nm, 'events'),
    os: path.join(nm, 'os-browserify'),
    path: path.join(nm, 'path-browserify'),
    process: path.join(nm, 'process/browser.js'),
    stream: path.join(nm, 'stream-browserify'),
    util: path.join(nm, 'util'),
    fs: emptyShim,
    net: emptyShim,
    tls: emptyShim,
    socks: emptyShim,
    'node-localstorage': emptyShim,
    'mime-types': emptyShim,
  },
}).then(() => {
  console.log('Built standalone mobile bundle ->', path.join(outDir, 'standalone.js'));
}).catch((e) => {
  console.error(e);
  process.exit(1);
});
