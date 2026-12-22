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
 *  - Microphone (F15): only `media` permission, audio only, only for the app/dev origin (installPermissions());
 *    everything else is denied. The capture AudioWorklet is a Blob URL too (script-src/worker-src blob:).
 *    Recordings are saved through ipc `recordings:save` / `recordings:show-folder` (electron/recordings.ts)
 *    and `recordings:show-file` (reveal one audio file in Explorer; validated in electron/audio-files.ts).
 *  - Recording → notes (F15, MR.3): ipc `audio:open` = dialog for one audio file → bytes + path (electron/audio-files.ts);
 *    calibration and transcription run in the renderer (a Web Worker from the app bundle: worker-src 'self').
 *  - Scan recognition (M1.5): ipc `recognize:scan` / `recognize:cancel`, event `recognize:progress`
 *    (electron/recognition/: file dialog, one Audiveris child process per page; the renderer builds the Score).
 *  - Navigation away from the app origin and window.open are blocked; http(s) links open in the system browser.
 *  - Start URL: `app://bandura/` (dev: the ng serve origin); the Angular router (path URLs) redirects '' -> /library.
 *    Pages /library, /composition, /instruments; reload / deep links work through the SPA fallback.
 *  - Smoke mode: `BANDURA_SMOKE=1` — load, log renderer console / load failures, run sanity
 *    checks (start page ends with /library, deep-link reload on /composition renders, secure context,
 *    AudioWorklet from blob:, fetch of demo/chords.musicxml), print
 *    `SMOKE {json}` and exit 0 (ok) / 1 (problems). Works with or without `--dev`.
 *    Drivers first navigate by clicking the rail links (`a[href="/composition"]`, `a[href="/instruments"]`).
 *    With `BANDURA_SMOKE_SCAN="<img1>;<img2>"` it also opens the rail's «Відкрити» dialog → «Скан…» → «Вибрати сторінки…» (the file dialog is bypassed with those files),
 *    waits for the real pipeline (Audiveris -> scoreFromScan -> player -> library) and reports the loaded piece / error.
 *    `BANDURA_SMOKE_IDB=write|read` checks that IndexedDB/localStorage persist under app:// across runs (write in one
 *    run, read in the next) and dumps the library (core/library rows: titles, pages, sizes).
 *    `BANDURA_SMOKE_USERDATA=<dir>` keeps smoke runs out of the real profile (library, Audiveris config).
 *    `BANDURA_SMOKE_AUDIO="<strings 1-21.wav>;<take.wav>"` (MR.3): the wizard fills from the first file → «Зберегти»,
 *    then the rail's «Відкрити» dialog → «Запис…» with the second — in the real renderer (worker under CSP); reports rows, notes, timing.
 *  - Library (M2b-L): IndexedDB of the renderer (core/library, Dexie) in <userData>; it works because `app` is a
 *    standard scheme (storage APIs are disabled for non-standard ones) with a stable origin app://bandura.
 *
 * Build: `tsc -p tsconfig.electron.json` -> dist-electron/electron/*.js (package.json "main").
 */
import { app, BrowserWindow, ipcMain, Menu, net, protocol, session, shell } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { openAudioFile, showRecordingFile, smokeAudioPaths } from './audio-files';
import { cancelRecognize, pickScanFiles, recognizeFiles, smokeScanPaths } from './recognition';
import { saveRecording, showRecordingsFolder } from './recordings';

const isDev = process.argv.includes('--dev');
const isSmoke = process.env['BANDURA_SMOKE'] === '1';

const SCHEME = 'app';
const APP_ORIGIN = `${SCHEME}://bandura`;
const DEV_PORT = process.env['BANDURA_DEV_PORT'] ?? '4300'; // = angular.json serve.options.port; override only if 4300 is taken (also pass --port to ng serve)
const DEV_ORIGIN = `http://localhost:${DEV_PORT}`;
const DEV_WS = `ws://localhost:${DEV_PORT}`;
// dist-electron/electron/main.js -> project (or app.asar) root
const WEB_ROOT = path.join(__dirname, '..', '..', 'dist', 'bandura-visual', 'browser');

if (isSmoke && process.env['BANDURA_SMOKE_USERDATA']) app.setPath('userData', process.env['BANDURA_SMOKE_USERDATA']);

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

function isAppOrigin(url: string): boolean {
  try {
    const u = new URL(url); // Node gives origin 'null' for the custom app: scheme, so compare scheme + host
    return `${u.protocol}//${u.host}` === (isDev ? DEV_ORIGIN : APP_ORIGIN);
  } catch {
    return false;
  }
}

/** Audio-only microphone access for our own origin; every other permission is refused. */
function installPermissions(): void {
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback, details) => {
    const types = (details as { mediaTypes?: string[] }).mediaTypes ?? [];
    callback(
      permission === 'media' && isAppOrigin(details.requestingUrl) && types.length > 0 && types.every((t) => t === 'audio'),
    );
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission, requestingOrigin, details) => {
    const type = (details as { mediaType?: string }).mediaType;
    return permission === 'media' && isAppOrigin(requestingOrigin) && (type === 'audio' || type === 'unknown' || type === undefined);
  });
}

/** IPC from the preload; only our own page may call, arguments are validated in recordings.ts. */
function installIpc(): void {
  const trusted = (e: Electron.IpcMainInvokeEvent) => {
    if (!e.senderFrame || !isAppOrigin(e.senderFrame.url)) throw new Error('untrusted sender');
  };
  ipcMain.handle('recordings:save', (e, fileName: unknown, wav: unknown) => {
    trusted(e);
    return saveRecording(fileName, wav);
  });
  ipcMain.handle('recordings:show-folder', (e) => {
    trusted(e);
    return showRecordingsFolder();
  });
  ipcMain.handle('recordings:show-file', (e, file: unknown) => {
    trusted(e);
    return showRecordingFile(file);
  });
  ipcMain.handle('audio:open', (e, purpose: unknown) => {
    trusted(e);
    return openAudioFile(BrowserWindow.fromWebContents(e.sender), purpose);
  });
  ipcMain.handle('recognize:scan', async (e) => {
    trusted(e);
    const files = await pickScanFiles(BrowserWindow.fromWebContents(e.sender));
    if (!files) return null;
    return recognizeFiles(files, (p) => {
      if (!e.sender.isDestroyed()) e.sender.send('recognize:progress', p);
    });
  });
  ipcMain.handle('recognize:cancel', (e) => {
    trusted(e);
    cancelRecognize();
  });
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

  // Path URLs: the router redirects '' -> /library; deep links and reloads go through the SPA fallback in serveApp().
  void win.loadURL(isDev ? DEV_ORIGIN : `${APP_ORIGIN}/`);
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
    out.banduraDesktop = window.banduraDesktop ? Object.keys(window.banduraDesktop) : null; // keys only: functions are not cloneable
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
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 1 } },
      });
      const track = stream.getAudioTracks()[0];
      const settings = track.getSettings();
      const ctx = new AudioContext(settings.sampleRate ? { sampleRate: settings.sampleRate } : undefined);
      const wurl = URL.createObjectURL(new Blob(
        ['class C extends AudioWorkletProcessor{constructor(){super();this.n=0}process(i){const c=i[0]&&i[0][0];if(c){this.n+=c.length}this.port.postMessage(this.n);return true}}registerProcessor("smoke-c",C)'],
        { type: 'text/javascript' }));
      await ctx.audioWorklet.addModule(wurl);
      const node = new AudioWorkletNode(ctx, 'smoke-c', { numberOfOutputs: 0 });
      let frames = 0;
      node.port.onmessage = (e) => { frames = e.data; };
      ctx.createMediaStreamSource(stream).connect(node);
      await ctx.resume();
      await new Promise((r) => setTimeout(r, 1000));
      out.getUserMedia = { ok: true, label: track.label, settings, contextRate: ctx.sampleRate, framesIn1s: frames };
      stream.getTracks().forEach((t) => t.stop());
      await ctx.close();
    } catch (e) { out.getUserMedia = { ok: false, error: String(e) }; }
    try { out.devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput').length; } catch (e) { out.devices = String(e); }
    try { out.videoDenied = await navigator.mediaDevices.getUserMedia({ video: true }).then(() => false, () => true); } catch (e) { out.videoDenied = true; }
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
  if (checks['videoDenied'] !== true) problems.push('video capture was not denied');
  // getUserMedia may legitimately fail (no microphone on this machine): reported in `checks`, not a problem.
  if (!String(checks['url']).endsWith('/library')) problems.push('start page is not /library: ' + String(checks['url']));

  // Deep link: reload on /composition must be served by the SPA fallback and render the app.
  const reloaded = new Promise<void>((resolve) => wc.once('did-finish-load', () => resolve()));
  wc.executeJavaScript(`history.pushState(null, '', '/composition'); location.reload();`).catch(() => undefined);
  await Promise.race([reloaded, new Promise<void>((r) => setTimeout(r, 20000))]);
  await new Promise((r) => setTimeout(r, 2000));
  const deep = (await wc.executeJavaScript(
    `({ path: location.pathname, rendered: !!document.querySelector('app-root')?.children.length, player: !!document.querySelector('app-composition-rail') })`,
  )) as { path: string; rendered: boolean; player: boolean };
  checks['deepLink'] = deep;
  if (deep.path !== '/composition' || !deep.rendered || !deep.player) problems.push('deep link reload on /composition failed');

  if (smokeScanPaths()) {
    if (!(await gotoRoute(wc, '/composition', 'app-composition-rail'))) problems.push('scan: no /composition page');
    const t0 = Date.now();
    // The start-up piece (demo / last composition) is already loaded. Path: rail «Відкрити» → dialog «Скан…» → «Вибрати сторінки…»
    // (default type = composition; the file dialog is bypassed). Busy = the status line under the title; done = busy ended + dialog closed.
    const scan = (await wc.executeJavaScript(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const until = async (ok, ms) => {
        const end = Date.now() + ms;
        while (Date.now() < end) { if (ok()) return true; await sleep(200); }
        return false;
      };
      const dialogOpen = () => document.querySelector('app-open-dialog dialog[open]');
      const inDialog = (text) => { const d = dialogOpen(); return d && [...d.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(text)); };
      const busy = () => !!document.querySelector('app-piece-header .status');
      const open = document.querySelector('app-composition-rail button[aria-label="Відкрити"]');
      if (!open) return { error: 'no open button' };
      open.click();
      if (!(await until(() => !!dialogOpen(), 10000))) return { error: 'no open dialog' };
      if (!(await until(() => { const b = inDialog('Скан…'); return !!b && !b.disabled; }, 10000))) return { error: 'scan button missing or disabled' };
      inDialog('Скан…').click();
      if (!(await until(() => { const b = inDialog('Вибрати сторінки…'); return !!b && !b.disabled; }, 10000))) return { error: 'no scan-type step' };
      inDialog('Вибрати сторінки…').click();
      const deadline = Date.now() + 15 * 60 * 1000;
      let started = false;
      while (Date.now() < deadline) {
        await sleep(500);
        const err = document.querySelector('.error');
        if (err) return { error: err.textContent };
        if (busy()) started = true;
        else if (started) {
          await sleep(1500); // library save after load
          const late = document.querySelector('.error');
          if (late) return { error: late.textContent };
          if (dialogOpen() || !document.querySelector('app-piece-header h1')?.textContent) return { error: 'scan ended without a piece (cancelled or nothing picked)' };
          // M3b: open the «Скан» panel and count its pages and note boxes (data check, not a UI check).
          const toggle = [...document.querySelectorAll('label')].find((l) => l.textContent.trim() === 'Панель «Скан»')?.querySelector('input');
          if (toggle && !toggle.checked) toggle.click();
          await new Promise((r) => setTimeout(r, 2000));
          const viewer = document.querySelector('app-scan-viewer');
          const panel = viewer ? { pages: viewer.querySelectorAll('img').length, boxes: viewer.querySelectorAll('rect').length } : null;
          return { name: document.querySelector('app-piece-header h1')?.textContent, panel };
        }
      }
      return { error: 'timeout' };
    })()`)) as { name?: string; error?: string; panel?: unknown };
    checks['scan'] = { ...scan, totalSeconds: Math.round((Date.now() - t0) / 100) / 10 };
    if (scan.error) problems.push('scan: ' + scan.error);
  }

  if (smokeAudioPaths()) {
    const t0 = Date.now();
    if (!(await gotoRoute(wc, '/instruments', 'app-bandura-tabs'))) problems.push('audio: no /instruments page');
    const audio = (await wc.executeJavaScript(`(${smokeAudio.toString()})()`)) as { error?: string };
    checks['audio'] = { ...audio, totalSeconds: Math.round((Date.now() - t0) / 100) / 10 };
    if (audio.error) problems.push('audio: ' + audio.error);
  }

  const idbMode = process.env['BANDURA_SMOKE_IDB'];
  if (idbMode === 'write' || idbMode === 'read') {
    const idb = (await wc.executeJavaScript(`(${smokeStorage.toString()})('${idbMode}')`)) as { marker?: unknown; localStorage?: unknown };
    checks['storage'] = idb;
    if (!idb.marker) problems.push('IndexedDB marker missing');
    if (idb.localStorage !== 'yes') problems.push('localStorage marker missing');
  }

  console.log('SMOKE ' + JSON.stringify({ ok: problems.length === 0, problems, checks }));
  app.exit(problems.length ? 1 : 0);
}

/** Clicks the rail link `a[href="<route>"]` and waits (up to 10 s) until `selector` exists on the page. */
async function gotoRoute(wc: Electron.WebContents, route: string, selector: string): Promise<boolean> {
  return (await wc.executeJavaScript(`(async () => {
    const link = document.querySelector('a[href="${route}"]');
    if (!link) return false;
    link.click();
    const end = Date.now() + 10000;
    while (Date.now() < end) {
      if (document.querySelector('${selector}')) return true;
      await new Promise((r) => setTimeout(r, 200));
    }
    return false;
  })()`)) as boolean;
}

/**
 * Runs IN THE RENDERER (serialized with toString), MR.3: calibration from the first smoke file, then transcription of the
 * second, through the real buttons (dialogs bypassed in audio-files.ts). Data checks only: rows, problems, piece, notes.
 */
async function smokeAudio(): Promise<Record<string, unknown>> {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const button = (root: ParentNode, text: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(text));
  const until = async (ok: () => boolean, ms: number) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (ok()) return true;
      await sleep(200);
    }
    return false;
  };
  const out: Record<string, unknown> = {};
  const error = () => document.querySelector('.error')?.textContent ?? null; // any page: errors of the player
  // the bandura wizard (BV-14): «Калібрувати» (tab «⋯») → «Далі» → «Заповнити з запису» → «Відкрити файл…» → «Далі» → «Зберегти»
  const calibrate = [...document.querySelectorAll('button')].find((b) => /^(Пере)?[Кк]алібрувати/.test(b.textContent?.trim() ?? ''));
  if (!calibrate) return { error: 'no calibrate button' };
  calibrate.click();
  const dialogOpen = () => document.querySelector('app-bandura-wizard-dialog dialog[open]');
  if (!(await until(() => !!dialogOpen(), 10000))) return { error: 'no wizard dialog' };
  const dialog = dialogOpen()!;
  button(dialog, 'Далі')?.click();
  await sleep(300);
  const t0 = performance.now();
  button(dialog, 'Відкрити файл')?.click();
  const measured = () => /Виміряно\s+(\d+)/.exec(dialog.querySelector('footer .dim')?.textContent ?? '')?.[1];
  if (!(await until(() => !!measured() && measured() !== '0' || !!dialog.querySelector('.error'), 120000))) return { error: 'calibration timeout' };
  out['calibrationMs'] = Math.round(performance.now() - t0);
  if (dialog.querySelector('.error')) return { ...out, error: dialog.querySelector('.error')?.textContent };
  out['rows'] = dialog.querySelectorAll('table.rows tbody tr').length;
  out['measured'] = Number(measured());
  out['problems'] = [...dialog.querySelectorAll('.banner .small')].map((el) => el.textContent);
  button(dialog, 'Далі')?.click();
  await sleep(300);
  button(dialog, 'Зберегти')?.click();
  if (!(await until(() => !dialogOpen(), 10000))) return { ...out, error: 'calibration not saved' };
  // «Запис…» is in the «Відкрити» dialog (BV-6): go to the player page through the rail, open the dialog with the rail's
  // «Відкрити», wait until «Запис…» is enabled (calibration re-read); busy = the status line under the title.
  (document.querySelector('a[href="/composition"]') as HTMLElement | null)?.click();
  if (!(await until(() => !!document.querySelector('app-composition-rail'), 10000))) return { ...out, error: 'no /composition page' };
  const openButton = document.querySelector('app-composition-rail button[aria-label="Відкрити"]') as HTMLButtonElement | null;
  if (!openButton) return { ...out, error: 'no open button' };
  const t1 = performance.now();
  openButton.click();
  const openDialog = () => document.querySelector('app-open-dialog dialog[open]');
  if (!(await until(() => !!openDialog(), 10000))) return { ...out, error: 'no open dialog' };
  const recordButton = () => button(openDialog() ?? document, 'Запис…') as HTMLButtonElement | undefined;
  if (!(await until(() => !!recordButton() && !recordButton()!.disabled, 10000))) return { ...out, error: 'record button disabled' };
  const busy = () => !!document.querySelector('app-piece-header .status');
  recordButton()!.click();
  let started = false;
  const done = await until(() => {
    if (busy()) started = true;
    return (started && !busy()) || !!error();
  }, 300000);
  out['transcribeMs'] = Math.round(performance.now() - t1);
  if (!done) return { ...out, error: 'transcription timeout' };
  await sleep(1500); // library save after load
  out['name'] = document.querySelector('app-piece-header h1')?.textContent ?? null;
  out['error'] = error() ?? undefined;
  const req = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => ((r.onsuccess = () => res(r.result)), (r.onerror = () => rej(r.error))));
  const lib = await req(indexedDB.open('bandura-visual-library'));
  const all = (store: string) => req(lib.transaction(store).objectStore(store).getAll()) as Promise<Record<string, any>[]>;
  const recs = (await all('compositions')).filter((c) => c['source'] === 'recording');
  out['library'] = {
    recordings: recs.map((c) => ({ title: c['title'], notes: c['doc'].notes.length, recording: c['recording'] })),
    calibrations: (await all('calibrations')).length,
  };
  lib.close();
  return out;
}

/** Runs IN THE RENDERER (serialized with toString): raw IndexedDB marker + a dump of the app library. */
async function smokeStorage(mode: 'write' | 'read'): Promise<Record<string, unknown>> {
  const req = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => ((r.onsuccess = () => res(r.result)), (r.onerror = () => rej(r.error))));
  const open = (name: string, upgrade?: (db: IDBDatabase) => void) => {
    const r = indexedDB.open(name, upgrade ? 1 : undefined);
    if (upgrade) r.onupgradeneeded = () => upgrade(r.result);
    return req(r);
  };
  const out: Record<string, unknown> = { mode };
  const db = await open('bandura-smoke', (d) => d.createObjectStore('kv'));
  const kv = (m: IDBTransactionMode) => db.transaction('kv', m).objectStore('kv');
  if (mode === 'write') {
    await req(kv('readwrite').put({ at: Date.now() }, 'marker'));
    localStorage.setItem('bandura.smoke', 'yes');
  }
  out['marker'] = (await req(kv('readonly').get('marker'))) ?? null;
  out['localStorage'] = localStorage.getItem('bandura.smoke');
  db.close();
  const names = (await indexedDB.databases()).map((d) => d.name);
  out['databases'] = names;
  if (names.includes('bandura-visual-library')) {
    const lib = await open('bandura-visual-library');
    const all = (store: string) =>
      (lib.objectStoreNames.contains(store) ? req(lib.transaction(store).objectStore(store).getAll()) : Promise.resolve([])) as Promise<Record<string, any>[]>;
    out['library'] = {
      scans: (await all('scans')).map((s) => ({ title: s['title'], type: s['type'], pageCount: s['pageCount'], hashed: s['pagesHash'] !== null, deleted: s['deletedAt'] !== null })),
      compositions: (await all('compositions')).map((c) => ({ title: c['title'], source: c['source'], rev: c['rev'], scan: c['scanId'] ?? null, notes: c['doc'].notes.length, deleted: c['deletedAt'] !== null })),
      versions: (await all('versions')).length,
      pages: [...(await all('pages')), ...(await all('scanPages'))].map((p) => ({ index: p['index'], width: p['width'], height: p['height'], scale: p['scale'], bytes: p['png'].byteLength })),
    };
    lib.close();
  }
  out['name'] = document.querySelector('.name')?.textContent ?? null;
  return out;
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  installPermissions();
  installIpc();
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
  if (isSmoke) {
    // A crashed driver must still print SMOKE and exit, not hang until the caller's timeout.
    runSmoke(win).catch((e: unknown) => {
      const why = e instanceof Error ? e.message : JSON.stringify(e);
      console.log('SMOKE ' + JSON.stringify({ ok: false, problems: ['smoke crashed: ' + why] }));
      app.exit(1);
    });
  }
});

app.on('window-all-closed', () => app.quit());
