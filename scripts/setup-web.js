/* global __dirname */
// Copies Skia's WebAssembly build into public/ for the browser preview.
const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, '..', 'node_modules', 'canvaskit-wasm', 'bin', 'full', 'canvaskit.wasm');
const dest = path.join(__dirname, '..', 'public', 'canvaskit.wasm');
fs.mkdirSync(path.dirname(dest), { recursive: true });
if (!fs.existsSync(dest) || fs.statSync(dest).size !== fs.statSync(src).size) fs.copyFileSync(src, dest);

// expo-sqlite's web worker returns BLOB columns as views into WebAssembly
// memory (wa-sqlite's column_blob). When a query returns several rows, later
// steps overwrite the bytes of earlier ones before they are posted back, so
// stored ink decodes as garbage in the browser preview. Copy each blob as it
// is read. Native builds use SQLite directly and are not affected.
const worker = path.join(__dirname, '..', 'node_modules', 'expo-sqlite', 'web', 'worker.ts');
if (fs.existsSync(worker)) {
  const code = fs.readFileSync(worker, 'utf8');
  const from = 'value = sqlite3.column_blob(stmt, index);';
  if (code.includes(from)) fs.writeFileSync(worker, code.replace(from, 'value = sqlite3.column_blob(stmt, index).slice();'));
}
