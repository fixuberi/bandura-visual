---
name: BuildInstaller
description: Build a platform-specific installer for the Angular + Electron application (ng build, tsc for electron/, electron-builder)
---

# /BuildInstaller

Build a platform-specific installer: Angular renderer build, main-process compile, then electron-builder.

## Usage

```
/BuildInstaller [platform]
```

## Arguments

- `platform`: Optional. `mac`, `win`, or `linux`. Defaults to the current platform.

## Process

### Step 1: Detect Environment

1. Determine the current OS platform
2. Verify the target platform matches the current OS (no cross-compilation)
3. Check the Node.js version against Angular's supported range (`^20.19`, `^22.12` or `^24`)
4. Verify dependencies are installed (`node_modules/` present, lockfile unchanged)

### Step 2: Pre-Build Validation

1. Check for uncommitted changes (warn if present)
2. Verify the `package.json` version
3. Check that build assets exist (icons, entitlements)
4. Validate the electron-builder config (`package.json` `build` or `electron-builder.yml`):
   - `files` includes the Angular output (`dist/<project>/browser/**`), the compiled `electron/` output and `package.json`
   - `main` in `package.json` points at the compiled `electron/main.js`
5. Run `/RunElectronTests all`; stop on failures unless the user says to continue

### Step 3: Build

Read the `package.json` scripts first. If one script already runs the whole pipeline (for example `electron:dist` or `dist`), use it. Otherwise run the steps:

```bash
npx ng build                               # renderer → dist/<project>/browser/
npx tsc -p tsconfig.electron.json          # main + preload → compiled output
npx electron-builder --{platform}          # installer → output dir (default release/)
```

- Clean previous outputs first (Angular output, compiled `electron/` output, the electron-builder output folder)
- `ng build` uses the production configuration by default; budget errors fail the build
- Platform targets: `--win nsis`, `--mac dmg`, `--linux AppImage` unless the config sets them

### Step 4: Report Results

- Installer path, file name, type and size
- Version in the build
- Warnings (budgets, missing icons, unsigned build)

## Platform Rules

- **macOS**: must run on macOS. Creates .dmg
- **Windows**: must run on Windows (native, not WSL). Creates NSIS .exe
- **Linux**: must run on Linux. Creates .AppImage

If the user asks for a cross-platform build, explain why it's not supported and suggest building on the target platform.

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| Blank window in the installed app | Wrong `loadFile` path, absolute `<base href>`, or path-based routing under `file://` | Load `dist/<project>/browser/index.html`; relative base href; hash routing |
| `Cannot find module` at start | `main` points at a file not in `files` | Fix `main` and `files` |
| Native module mismatch | Wrong Electron ABI | `npx electron-builder install-app-deps` |
| Icon format error | Wrong format | .icns (Mac), .ico (Win) |
| Code sign failure | Missing certificate | Set `CSC_LINK` / `CSC_KEY_PASSWORD` |
