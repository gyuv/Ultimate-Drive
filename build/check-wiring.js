// Static wiring check: every element id the renderer touches must exist in index.html,
// and the engine must expose the app-key helpers used by the IPC handlers.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'renderer', 'app.js'), 'utf8');
const engine = fs.readFileSync(path.join(root, 'src', 'engine.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const apiSrc = fs.readFileSync(path.join(root, 'src', 'api.js'), 'utf8');
const webApi = fs.readFileSync(path.join(root, 'renderer', 'web-api.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
const stub = fs.readFileSync(path.join(root, 'build', 'stub-preload.js'), 'utf8');

const htmlIds = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
const used = new Set([...js.matchAll(/\$\('([^']+)'\)/g)].map((m) => m[1]));
const missing = [...used].filter((id) => !htmlIds.has(id));

console.log('ids in html        :', htmlIds.size);
console.log('ids used by app.js :', used.size);
console.log('missing in html    :', missing.length ? missing.join(', ') : '(none)');

const checks = {
  'engine.apiKeySource': /apiKeySource\(\)\s*\{/.test(engine),
  'engine.setApiKey': /async setApiKey\(/.test(engine),
  'engine.clearApiKey': /async clearApiKey\(/.test(engine),
  'state exposes apiKey': /apiKey:\s*this\.apiKeySource\(\)/.test(engine),
  'ipc salvarChaveApi': /\ssalvarChaveApi:/.test(apiSrc),
  'ipc limparChaveApi': /\slimparChaveApi:/.test(apiSrc),
  'preload exposes key fns': /salvarChaveApi:/.test(preload) && /limparChaveApi:/.test(preload),
  'ipc verificarAtualizacao': /\sverificarAtualizacao:/.test(apiSrc),
  'preload exposes update fns': ['verificarAtualizacao:', 'ignorarAtualizacao:', 'abrirAtualizacao:']
    .every((k) => preload.includes(k)),
  'stub-preload knows update fns': ['verificarAtualizacao', 'ignorarAtualizacao', 'abrirAtualizacao']
    .every((k) => stub.includes(k)),
  // the update banner may only ever open this project's own release page
  'update link restricted': /url\.startsWith\(`https:\/\/github\.com\/\$\{atualizacao\.REPO\}\/releases\//.test(apiSrc),
  // every action the preload (desktop) exposes is implemented in src/api.js and bridged by web-api.js (browsers)
  'actions wired on desktop + web': [...preload.matchAll(/^\s+(\w+): call\('/gm)].map((m) => m[1]).every((k) => new RegExp(`\\s${k}:`).test(apiSrc) && webApi.includes(`'${k}'`)),
  'no youtube link': !/youtube|YT_URL|abrirLink/i.test(main + js + html + apiSrc),
  'footer credit': /based on Tele2Drive \(dimzfrantic\) &amp; Xerife TeleDisco \(Xerife Tech\)/.test(html),
};
let bad = 0;
for (const [k, v] of Object.entries(checks)) { console.log((v ? 'ok   ' : 'FAIL ') + k); if (!v) bad++; }
process.exit(missing.length || bad ? 1 : 0);
