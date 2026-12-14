---
name: ImplementFeature
description: Implement a feature end-to-end in an Angular + Electron app, routing renderer, main-process and IPC work to specialist agents
---

# ImplementFeature

Full feature implementation workflow for Angular + Electron desktop applications.

## Purpose

Orchestrates feature implementation across the Angular renderer (`src/app/<feature>/`), framework-free domain code (`src/core/`), the main process (`electron/`) and the IPC bridge between them.

## Arguments

- `feature`: Feature name or description (required)
- `linearIssue`: Task management issue ID (optional, for linking)
- `stack`: Technology requirements array (optional)
  - `database` - Requires schema/storage changes
  - `api` - Requires IPC channels or external API
  - `ui` - Requires renderer components
  - `native` - Requires native OS integration
- `skipSpec`: Skip specification generation (default: false)

## Execution

1. Invoke `feature-workflow` task with action: `implement`
   - Discovery: Finds requirements from PRDs, documentation, task management
   - Specification: Generates or loads feature spec
   - Approval: Presents plan for confirmation
   - Implementation: Routes to specialist agents (see Agent Routing)
   - Verification: `/RunElectronTests all`
   - Update: Syncs task management with progress

2. Display:
   - Requirements summary
   - Implementation plan (renderer, core, IPC, main process)
   - Generated code locations
   - Next steps

## Prerequisites

- Requirements exist in PRD, documentation, or task management
- Session active (recommended)

## Output Files

- `/docs/specs/{feature-name}.md` (if generated)
- Code files as specified

## Example

```
/ImplementFeature feature="File drag-and-drop import" linearIssue="PROJ-301" stack=["native", "ui"]
```

## Related

- `/FixBug` - For bug fixes
- `/RefactorCode` - For refactoring
- `/CreateComponent` - Scaffold Angular components
- `/RunElectronTests` - Renderer specs and main-process type-check
- `/BuildInstaller` - Build distribution packages

## Tasks Invoked

- `feature-workflow.implement`
- `requirement-discovery.discover`
- `context-loader.loadForFeature`
- `mcp-sync.syncLinear`

## Agent Routing

| Requirement Type | Agent | When to Use |
|------------------|-------|-------------|
| Renderer UI (`src/app/`) | `angular-specialist` | Components, templates, signals, feature services, SCSS, specs |
| Main process, native OS (`electron/`) | `electron-specialist` | Windows, menus, dialogs, file system, child processes, app lifecycle |
| IPC channels, preload, bridge service | `ipc-architect` | New or changed channels between `electron/` and the renderer |
| Database/storage | `schema-designer` | Schema or persistent storage changes |
| Tests | `test-planner` | Test specifications |
| Anything else | `code-writer` | Framework-free code in `src/core/`, build scripts, config |

**Prefer the specialists above for implementation in this variant's domain.** `code-writer`
remains available from the base layer for generic code that none of them covers - route there
only when no specialist fits.

## Approval Checkpoints

The workflow pauses for approval:
1. After specification generation
2. Before database/storage migrations
3. Before major file creation
