/* global __dirname */
// Copies Skia's WebAssembly build into public/ for the browser preview.
const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, '..', 'node_modules', 'canvaskit-wasm', 'bin', 'full', 'canvaskit.wasm');
const dest = path.join(__dirname, '..', 'public', 'canvaskit.wasm');
fs.mkdirSync(path.dirname(dest), { recursive: true });
if (!fs.existsSync(dest) || fs.statSync(dest).size !== fs.statSync(src).size) fs.copyFileSync(src, dest);
