# CLAUDE.md - Angular + Electron Desktop Application

## Project Overview

This is a cross-platform desktop application built with Electron, an Angular 21 renderer, and TypeScript.

## Architecture

### Process Model
- **Main Process** (`electron/`): Node.js process managing windows, file system, native OS features. Entry `electron/main.ts`, compiled by `tsconfig.electron.json`
- **Preload Script** (`electron/preload.ts`): Sandboxed bridge exposing one typed API object via contextBridge
- **Renderer** (`src/app/`): Angular application, one folder per feature (`src/app/<feature>/`)
- **Core** (`src/core/`): Framework-free domain logic used by features
- **Styles** (`src/styles/` + `src/styles.scss`): Global SCSS tokens, mixins and the global stylesheet

### Security Model
- `contextIsolation: true` - renderer cannot access Node.js
- `nodeIntegration: false` - no direct Node.js API access
- `sandbox: true` - renderer and preload run sandboxed
- All IPC validated in the main process
- DevTools disabled in production

## Development

```bash
npm install                              # Install dependencies
npx ng serve                             # Renderer only, in a browser (no bridge)
npx ng test --watch=false                # Renderer specs (Vitest via @angular/build:unit-test)
npx tsc -p tsconfig.electron.json        # Compile main process + preload
npx ng build                             # Production renderer build
npx electron-builder                     # Package the installer
```

The `package.json` scripts wrap these (dev with Electron, start, dist); prefer them.

## Key Patterns

### Renderer (Angular)
- Standalone components, `ChangeDetectionStrategy.OnPush`, signal inputs/outputs
- Built-in control flow (`@if`, `@for` with `track`, `@defer`)
- State in signals (`signal`, `computed`, `linkedSignal`); services via `inject()`
- Component files: `name.ts`, `name.html`, `name.scss`, `name.spec.ts`
- New components: `/CreateComponent <feature>/<name>`

### IPC
- Path of a call: component → bridge service → `window.<bridge>` → `electron/preload.ts` → `ipcMain.handle` in `electron/<domain>.ts`
- One bridge API type, included by both the renderer and the Electron tsconfig
- Only the bridge service touches `window.<bridge>`; it handles the bridge being absent (`ng serve`, `ng test`)
- Request-response: `invoke` / `handle`; events: `webContents.send` → preload listener → signal

### Testing
- Specs next to the code (`*.spec.ts`), Vitest with `TestBed`; `vi.fn()` doubles
- Zoneless: `await fixture.whenStable()` instead of `fakeAsync`
- Specs use a fake bridge service, never `window`

## Build and Distribution

- Pipeline: `ng build` → `tsc -p tsconfig.electron.json` → `electron-builder`
- The packaged app loads `dist/<project>/browser/index.html` under `file://`: hash routing, relative base href
- **macOS**: Build on macOS only. Output: .dmg
- **Windows**: Build on Windows only. Output: .exe (NSIS)
- No cross-compilation supported

## Agent Routing

This project uses the **angular-electron** variant. When performing coding tasks:
- Prefer the variant's specialists for work in their domain
- Variant agents:
  - `angular-specialist`: Expert in the Angular 21 renderer of an Electron app - standalone components, signals, built-in control flow, services/DI, SCSS, and Vitest specs via @angular/build:unit-test
  - `electron-specialist`: Expert in Electron main-process architecture, window management, native OS integration, and cross-platform desktop packaging for an Angular-rendered app
  - `ipc-architect`: Designs secure, typed IPC channels between the Electron main process (electron/) and the Angular renderer, through a contextBridge preload and a single Angular bridge service
- Fall back to the base `code-writer` for generic code no specialist covers (build scripts,
  config, plain utility modules)
- Base agents retained for: review, testing, documentation, planning, analysis
