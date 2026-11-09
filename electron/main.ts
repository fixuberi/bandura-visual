/**
 * Electron main process: the desktop shell around the Angular renderer.
 *
 * How it works
 *  - One BrowserWindow ("Бандура"), no app menu. The renderer is sandboxed
 *    (contextIsolation, no Node, sandbox, webSecurity); it talks to main only through the
 *    preload API (electron/preload.ts -> window.banduraDesktop, type in src/app/desktop/desktop-api.ts).
 *  - Production: the Angular build (dist/bandura-visual/browser) is served from a privileged
 *    custom scheme `app://bandura/` (standard + secure + fetch-capable), NOT file:// — fetch()
 *    and AudioWorklet need that. serveApp() maps URLs into the build dir (traversal-guarded,
 *    SPA fallback to index.html for extension-less paths) and adds the CSP header.
 *  - Dev (`--dev`): loads `ng serve` at http://localhost:4300 (port set in angular.json); CSP is injected via
 *    session.webRequest and additionally allows that origin + websocket (and inline scripts,
 *    which the dev server needs). F12 / Ctrl+Shift+I toggle DevTools.
 *  - CSP: see buildCsp(). Production script-src has no 'unsafe-inline'; blob: is allowed
 *    because the playback AudioWorklet is loaded from a Blob URL.
 *  - Navigation away from the app origin and window.open are blocked; http(s) links open in the system browser.
 *  - Smoke mode: `BANDURA_SMOKE=1` — load, log renderer console / load failures, run sanity
 *    checks (secure context, AudioWorklet from blob:, fetch of demo/chords.musicxml), print
 *    `SMOKE {json}` and exit 0 (ok) / 1 (problems). Works with or without `--dev`.
 *
 * Build: `tsc -p tsconfig.electron.json` -> dist-electron/electron/*.js (package.json "main").
 */
import { app, BrowserWindow, Menu, net, protocol, session, shell } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

const isDev = process.argv.includes('--dev');
const isSmoke = process.env['BANDURA_SMOKE'] === '1';

const SCHEME = 'app';
const APP_ORIGIN = `${SCHEME}://bandura`;
const DEV_PORT = process.env['BANDURA_DEV_PORT'] ?? '4300'; // = angular.json serve.options.port; override only if 4300 is taken (also pass --port to ng serve)
const DEV_ORIGIN = `http://localhost:${DEV_PORT}`;
const DEV_WS = `ws://localhost:${DEV_PORT}`;
// dist-electron/electron/main.js -> project (or app.asar) root
const WEB_ROOT = path.join(__dirname, '..', '..', 'dist', 'bandura-visual', 'browser');

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

function buildCsp(): string {
  const self = isDev ? `'self' ${DEV_ORIGIN}` : `'self'`;
  const connect = isDev ? `'self' ${DEV_ORIGIN} ${DEV_WS}` : `'self'`;
  const script = isDev ? `${self} blob: 'unsafe-inline'` : `'self' blob:`;
  return [
    `default-src ${self}`,
    `script-src ${script}`,
    `worker-src ${self} blob:`,
    `style-src ${self} 'unsafe-inline'`,
    `img-src ${self} data: blob:`,
    `font-src ${self} data:`,
    `media-src ${self} blob:`,
    `connect-src ${connect}`,
  ].join('; ');
}

async function serveApp(request: Request): Promise<Response> {
  const csp = buildCsp();
  const { pathname } = new URL(request.url);
  let rel: string;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return new Response('Bad request', { status: 400 });
  }
  let file = path.normalize(path.join(WEB_ROOT, rel));
  if (file !== WEB_ROOT && !file.startsWith(WEB_ROOT + path.sep)) {
    return new Response('Forbidden', { status: 403 });
  }
  const isFile = (p: string) => fs.existsSync(p) && fs.statSync(p).isFile();
  if (!isFile(file)) {
    if (path.extname(rel)) return new Response('Not found', { status: 404 });
    file = path.join(WEB_ROOT, 'index.html');
  }
  const res = await net.fetch(pathToFileURL(file).toString());
  const headers = new Headers(res.headers);
  headers.set('Content-Security-Policy', csp);
  return new Response(res.body, { status: res.status, headers });
}

function isAppUrl(url: string): boolean {
  return url.startsWith(isDev ? DEV_ORIGIN : APP_ORIGIN);
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    title: 'Бандура',
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    show: !isSmoke,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });
  const wc = win.webContents;

  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  });
  wc.on('page-title-updated', (e) => e.preventDefault());

  if (isDev) {
    wc.on('before-input-event', (_e, input) => {
      const toggle = input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i');
      if (input.type === 'keyDown' && toggle) wc.toggleDevTools();
    });
  }

  void win.loadURL(isDev ? DEV_ORIGIN : `${APP_ORIGIN}/index.html`);
  return win;
}

async function runSmoke(win: BrowserWindow): Promise<void> {
  const wc = win.webContents;
  const problems: string[] = [];
  wc.on('console-message', (event) => {
    console.log(`[renderer:${event.level}] ${event.message}`);
    if (event.level === 'error') problems.push(`console error: ${event.message}`);
  });
  wc.on('did-fail-load', (_e, code, desc, url) => {
    problems.push(`did-fail-load ${code} ${desc} ${url}`);
  });
  const finished = new Promise<void>((resolve) => wc.once('did-finish-load', () => resolve()));
  await Promise.race([finished, new Promise<void>((r) => setTimeout(r, 20000))]);
  await new Promise((r) => setTimeout(r, 3000)); // let Angular bootstrap and log

  const checks = (await wc.executeJavaScript(`(async () => {
    const out = {};
    out.url = location.href;
    out.title = document.title;
    out.appRendered = !!document.querySelector('app-root')?.children.length;
    out.isSecureContext = window.isSecureContext;
    out.audioWorkletNode = typeof AudioWorkletNode;
    out.banduraDesktop = window.banduraDesktop ?? null;
    out.hasRequire = typeof require;
    try { out.demoStatus = (await fetch('demo/chords.musicxml')).status; } catch (e) { out.demoStatus = String(e); }
    try {
      const url = URL.createObjectURL(new Blob(
        ['class P extends AudioWorkletProcessor{process(){return true}}registerProcessor("smoke-p",P)'],
        { type: 'text/javascript' }));
      const ctx = new AudioContext();
      await ctx.audioWorklet.addModule(url);
      out.blobWorklet = 'ok';
      await ctx.close();
    } catch (e) { out.blobWorklet = String(e); }
    return out;
  })()`)) as Record<string, unknown>;

  if (!String(checks['url']).startsWith(isDev ? DEV_ORIGIN : APP_ORIGIN)) problems.push('wrong origin');
  if (!checks['appRendered']) problems.push('app-root empty');
  if (checks['isSecureContext'] !== true) problems.push('not secure context');
  if (checks['audioWorkletNode'] !== 'function') problems.push('no AudioWorkletNode');
  if (checks['demoStatus'] !== 200) problems.push('demo fetch failed');
  if (checks['blobWorklet'] !== 'ok') problems.push('blob worklet failed');
  if (checks['hasRequire'] !== 'undefined') problems.push('node leaked into renderer');
  if (!checks['banduraDesktop']) problems.push('preload API missing');

  console.log('SMOKE ' + JSON.stringify({ ok: problems.length === 0, problems, checks }));
  app.exit(problems.length ? 1 : 0);
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  if (isDev) {
    session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
      const headers = { ...details.responseHeaders };
      if (details.url.startsWith(DEV_ORIGIN)) headers['Content-Security-Policy'] = [buildCsp()];
      cb({ responseHeaders: headers });
    });
  } else {
    protocol.handle(SCHEME, serveApp);
  }
  const win = createWindow();
  if (isSmoke) void runSmoke(win);
});

app.on('window-all-closed', () => app.quit());
