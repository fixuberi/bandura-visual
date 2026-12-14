---
name: electron-build
description: Manage the build pipeline for Angular + Electron desktop applications, from pre-build checks through packaging
---

# Electron Build Task

## Task: electron-build

Manages the build pipeline for Angular + Electron desktop applications: `ng build` → `tsc -p tsconfig.electron.json` → `electron-builder`. Prefer the project's `package.json` scripts when they already chain these steps.

## Build Stages

### 1. Pre-Build Checks
- Verify the Node.js version is in Angular's supported range
- Check platform matches build target
- Validate `package.json`: `main` points at the compiled `electron/main.js`; electron-builder `files` covers the Angular output, the compiled `electron/` output and `package.json`
- Ensure all dependencies are installed
- Check for required build assets (icons, entitlements)
- Run `/RunElectronTests all`

### 2. Compile
- Renderer: `ng build` (production configuration) → `dist/<project>/browser/`
- Main process and preload: `tsc -p tsconfig.electron.json` → its `outDir`
- Shared bridge API type is compiled with the main process (type-only on the renderer side)
- Source maps off in production

### 3. Package
- `electron-builder --{platform}` (platform targets from the config)
- Native module rebuilding for the Electron ABI (`electron-builder install-app-deps`)
- Asset inclusion (icons, licenses, bundled tools under `extraResources`)

### 4. Post-Build
- Verify output artifacts exist and have expected sizes
- Optionally start the unpacked app once to catch a blank window (wrong `loadFile` path or routing under `file://`)
- Generate build report with version, platform, file sizes
- Clean temporary build artifacts

## Platform Matrix

| Platform | Installer | Tool |
|----------|-----------|------|
| macOS    | .dmg      | electron-builder |
| Windows  | .exe (NSIS) | electron-builder |
| Linux    | .AppImage | electron-builder |

## Build Output Structure

```
dist/<project>/browser/    # Angular renderer (ng build)
<electron outDir>/         # compiled electron/ (tsconfig.electron.json)
release/                   # electron-builder output (directories.output)
  ├── {AppName} Setup {version}.exe / .dmg / .AppImage
  ├── {platform}-unpacked/
  ├── latest-{platform}.yml
  └── *.blockmap
```

## Quality Gates

- [ ] `ng test --watch=false` passes
- [ ] `tsc -p tsconfig.electron.json` compiles without errors
- [ ] `ng build` succeeds within budgets
- [ ] Installer file is created and within the expected size range
- [ ] No devDependencies or `node_modules` source trees in the package beyond what `files` allows
- [ ] Source maps disabled in production
- [ ] DevTools disabled in production

## Environment Variables

- `CSC_LINK`: Code signing certificate (macOS)
- `CSC_KEY_PASSWORD`: Certificate password (macOS)
- `WIN_CSC_LINK`: Code signing certificate (Windows)

## Common Failure Modes

| Error | Cause | Fix |
|-------|-------|-----|
| Blank window when packaged | Wrong `loadFile` path, absolute base href, path routing under `file://` | Load `dist/<project>/browser/index.html`; relative base href; hash routing |
| Budget exceeded | Bundle or component style over `angular.json` budgets | Split with `@defer`/lazy routes, or adjust budgets deliberately |
| native module mismatch | Wrong Electron ABI | `electron-builder install-app-deps` |
| icon format error | Wrong icon format for platform | Use .icns (Mac), .ico (Win) |
| code sign failure | Missing certificate | Set `CSC_LINK` env variable |
| cross-compile failure | Building for wrong OS | Build on native platform |
