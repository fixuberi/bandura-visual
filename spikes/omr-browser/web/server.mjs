// Static server for the spike. COOP/COEP make the page crossOriginIsolated,
// which onnxruntime-web needs for multi-threaded WASM.
// /samples/* is served from ../downloads/samples (untrusted sample images).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const samples = path.resolve(root, '..', 'downloads', 'samples');
const port = Number(process.env.PORT || 8765);
const mime = {
  '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript',
  '.wasm': 'application/wasm', '.json': 'application/json', '.py': 'text/plain',
  '.zip': 'application/zip', '.whl': 'application/zip', '.onnx': 'application/octet-stream',
  '.jpg': 'image/jpeg', '.png': 'image/png',
};

http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const base = url.startsWith('/samples/') ? samples : root;
  const rel = url.startsWith('/samples/') ? url.slice('/samples/'.length) : url.slice(1) || 'index.html';
  const file = path.resolve(base, rel);
  if (!file.startsWith(base) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, {
    'Content-Type': mime[path.extname(file)] || 'application/octet-stream',
    'Content-Length': fs.statSync(file).size,
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cache-Control': 'no-store',
  });
  fs.createReadStream(file).pipe(res);
}).listen(port, () => console.log(`spike server on http://localhost:${port}`));
