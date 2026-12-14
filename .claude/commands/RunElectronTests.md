---
name: RunElectronTests
description: Run renderer specs (ng test, Vitest) and type-check the Electron main process, by scope
---

# /RunElectronTests

Run the checks for an Angular + Electron app: renderer unit tests through `@angular/build:unit-test` (Vitest) and a type-check of the main process.

## Usage

```
/RunElectronTests [scope]
```

## Arguments

- `scope`: Optional, default `all`.
  - `renderer` - `ng test` (Angular renderer and `src/core/` specs)
  - `main` - `tsc -p tsconfig.electron.json --noEmit` (main process and preload)
  - `all` - both, renderer first
  - a spec file or folder path - only those specs

## Process

### Step 1: Detect the Setup

- `angular.json` → `test` target uses `@angular/build:unit-test`; note its options (`runner`, `include`, `setupFiles`)
- `tsconfig.electron.json` exists (if not, ask which tsconfig compiles `electron/`)
- `package.json` scripts that wrap these commands; prefer them when they do the same thing (for example `npm test -- --watch=false`)
- Any extra test scripts (e.g., `test:e2e`); run them only when asked

### Step 2: Run by Scope

#### Renderer

```bash
npx ng test --watch=false
```

For a path scope:

```bash
npx ng test --watch=false --include <path>
```

#### Main

```bash
npx tsc -p tsconfig.electron.json --noEmit
```

This also checks the preload against the shared bridge API type. If the project has main-process unit tests, run them with the runner its scripts name.

#### All

Run renderer, then main. Run main even if renderer fails, so both results are reported.

### Step 3: Report Results

- Pass/fail per scope, with counts for the specs
- Failed specs: file, test name, assertion message
- Type errors: file:line and message
- Suggested fixes for common failures (below)

## Common Failures

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| View does not update in a spec | Zoneless: state not in a signal, or assertion before render | Use signals; `await fixture.whenStable()` before asserting |
| `fakeAsync`/`tick` errors | zone.js not loaded (zoneless app) | Use `await fixture.whenStable()` or Vitest fake timers |
| `window.<bridge>` undefined in a spec | Component reads the bridge directly | Inject the bridge service; provide a fake in `TestBed` |
| `No provider for ...` | Missing provider in `TestBed.configureTestingModule` | Provide the service or its fake |
| Preload type error after an API change | Bridge interface and preload out of sync | Update `electron/preload.ts` to match the interface |

## Notes

- Specs run in jsdom: no Electron, no display server needed
- Main-process code that imports `electron` cannot run in the renderer test runner; keep it out of `src/`
