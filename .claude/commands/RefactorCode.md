---
name: RefactorCode
description: Plan and execute code refactoring in Angular + Electron applications using specialist agents
---

# RefactorCode

Structured code refactoring with Angular + Electron architecture awareness and safety checks.

## Purpose

Guides refactoring using specialist agents, respecting the boundaries between the Angular renderer (`src/app/`), framework-free code (`src/core/`), the bridge service and the main process (`electron/`).

## Arguments

- `target`: File, module, or pattern to refactor (required)
- `goal`: Refactoring goal (optional)
  - `simplify` - Reduce complexity
  - `extract` - Extract reusable modules
  - `consolidate` - Merge duplicate code
  - `modernize` - Update to current Angular and Electron patterns
- `linearIssue`: Task management issue ID (optional)

## Execution

1. Invoke `feature-workflow` task with action: `plan` (refactor mode)
   - Analysis: Assess current code structure with process boundary awareness
   - Plan: Generate refactoring plan
   - Approval: Present plan for confirmation
   - Implementation: Execute via specialist agents
   - Verification: Ensure no regressions

## Refactoring Types

| Goal | Description | Risk Level |
|------|-------------|------------|
| `simplify` | Reduce complexity | Low |
| `extract` | Move domain logic out of components into `src/core/` or a feature service | Medium |
| `consolidate` | Merge duplicate implementations across features or processes | Medium |
| `modernize` | Signals instead of decorators/`BehaviorSubject` state, built-in control flow, `inject()`, standalone, current Electron security defaults | High |

For `modernize`, prefer the Angular CLI migrations where they exist (`ng generate @angular/core:control-flow`, `:signal-input-migration`, `:inject`, `:standalone`) and review their diff.

## Safety Checks

Before refactoring:
- Identify renderer/main process boundaries and the bridge service
- Check context isolation compliance
- Verify IPC channel contracts (bridge API type)
- Check spec coverage of the target

After refactoring:
- `/RunElectronTests all` passes (specs and main-process type-check)
- No component reads `window.<bridge>` directly; no Node/Electron imports in `src/`
- Platform-specific verification if `electron/` changed

## Agent Routing

| Target Type | Agent | Purpose |
|-------------|-------|---------|
| Renderer components, services, templates, SCSS | `angular-specialist` | Renderer refactoring |
| Main process code (`electron/`) | `electron-specialist` | Main process refactoring |
| IPC channels, preload, bridge service | `ipc-architect` | IPC refactoring |
| Database/storage | `schema-designer` | Schema refactoring |
| Anything else | `code-writer` | Framework-free code in `src/core/`, scripts, config |

**Prefer the specialists above for refactoring in this variant's domain.** `code-writer`
remains available from the base layer for generic code that none of them covers - route there
only when no specialist fits.

## Approval Checkpoint

The workflow pauses for approval after the refactoring plan is generated, before any code changes.
