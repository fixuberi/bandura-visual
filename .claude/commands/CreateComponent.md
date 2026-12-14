---
name: CreateComponent
description: Create a standalone Angular component in a renderer feature folder with the Angular CLI (.ts, .html, .scss, .spec.ts)
---

# /CreateComponent

Create a standalone Angular component under `src/app/<feature>/` with `ng generate component`.

## Usage

```
/CreateComponent <feature>/<name> [--flat]
```

## Arguments

- `<feature>/<name>`: Feature folder and component name in kebab-case (e.g., `library/track-list`, `settings/theme-picker`)

## Options

- `--flat`: Put the files directly in `src/app/<feature>/` instead of a `<name>/` subfolder

## Process

### Step 1: Gather Component Information

Use AskUserQuestion for anything the argument does not settle:
- **Feature**: existing folder under `src/app/` or a new one
- **Name**: kebab-case; the CLI derives the class name (`track-list` → `TrackList` with the v20+ schematics)
- **Inputs/outputs**: the `input()`, `output()` and `model()` members it needs
- **State**: local signals only, or a feature service (existing or new)
- **Desktop access**: whether it needs data from the main process (then it injects the bridge service; see `ipc-architect`)

### Step 2: Check Existing Code

Before generating, check `src/app/<feature>/` and neighboring features for:
- Components with similar names or purpose
- The feature's service the component should use
- Conventions in use: file naming, SCSS tokens from `src/styles/`, `host` bindings, spec style

### Step 3: Generate with the Angular CLI

Preview first, then run:

```bash
npx ng generate component <feature>/<name> --dry-run
npx ng generate component <feature>/<name>
```

- Defaults come from `angular.json` `schematics`. If they do not already set them, pass `--style=scss` and `--change-detection=OnPush`
- Expected files: `<name>.ts`, `<name>.html`, `<name>.scss`, `<name>.spec.ts` (older schematics add a `.component` suffix: keep whatever the project uses)
- Never pass `--standalone=false`; never add the component to an NgModule

### Step 4: Fill In the Component

Hand the generated files to `angular-specialist` to:
- Add signal inputs/outputs and the template with built-in control flow (`@if`, `@for` with `track`)
- Style with tokens/mixins from `src/styles/` via `@use`
- Inject the feature service or the bridge service with `inject()`; never read `window.<bridge>` in the component
- Write the spec with `TestBed` and Vitest (`vi.fn()` doubles, a fake bridge service if needed)

### Step 5: Verify and Report

1. `npx ng test --watch=false --include src/app/<feature>/**` passes
2. Report the created files and where to use the component (parent template import, route, or `@defer` block)
3. If new IPC is needed, list the channels for `ipc-architect`

## Example Output

```
Created component: library/track-list

Files created:
  src/app/library/track-list/track-list.ts
  src/app/library/track-list/track-list.html
  src/app/library/track-list/track-list.scss
  src/app/library/track-list/track-list.spec.ts

Integration:
  Add TrackList to the imports of the library page component and place <app-track-list> in its template.
  Uses the existing library service; no IPC changes.
```

## Related Commands

- `/ImplementFeature` - Full feature work including components
- `/RunElectronTests renderer` - Run renderer specs
