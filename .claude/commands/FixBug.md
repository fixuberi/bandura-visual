---
name: FixBug
description: Diagnose and fix bugs in Angular + Electron applications using specialist agents
---

# FixBug

Structured bug investigation and resolution workflow for Angular + Electron desktop applications.

## Purpose

Guides the bug fixing process using specialist agents for diagnosis and fix generation, with awareness of the process split: Angular renderer (`src/app/`), main process (`electron/`) and the IPC bridge.

## Arguments

- `description`: Bug description (required)
- `linearIssue`: Task management issue ID (optional)
- `affectedFiles`: Known affected files (optional)
- `severity`: Initial severity assessment (optional: `critical` | `high` | `medium` | `low`)

## Execution

1. Invoke `bug-workflow` task with action: `investigate`
   - Triage: Categorize severity and impact
   - Investigation: Analyze code paths across renderer, bridge and main process
   - Root Cause: Identify source of issue
   - Approval: Present findings before fix
   - Fix: Generate fix via specialist agents
   - Verification: Regression spec and `/RunElectronTests all`

2. Display:
   - Severity and impact assessment
   - Root cause analysis (with process identification)
   - Fix approach
   - Test verification plan

## Prerequisites

- Bug description or task management issue

## Example

```
/FixBug description="Window state not restored on restart" affectedFiles=["electron/main.ts"]
```

## Workflow Phases

### 1. Triage
- Categorize: Critical / High / Medium / Low
- Identify affected process (renderer, main, or IPC)
- Check whether it happens only in Electron or also under `ng serve`
- Assess platform specificity (macOS, Windows, Linux)

### 2. Investigation
- Reproduce the issue
- Check common pitfalls: view not updating (state outside signals under zoneless), missing bridge under `ng serve`, IPC listener leaks, `file://` routing, context isolation
- Analyze suspected code paths in both processes
- Review recent changes (git blame)

### 3. Root Cause Analysis
- Trace issue to source process and module
- Classify: change detection, IPC failure, memory leak, native API misuse, renderer error, packaging
- Assess security implications (context isolation, node integration)

### 4. Approval Checkpoint
**STOP** - Present findings for review before proceeding

### 5. Fix Implementation
- Route to appropriate specialist agent based on root cause
- Add a failing spec first where the bug is reachable from `ng test`

### 6. Verification
- `/RunElectronTests all`
- Outline manual verification (per-platform if needed)

## Tasks Invoked

- `bug-workflow.investigate`
- `context-loader.loadForBug`
- `mcp-sync.syncLinear`

## Agent Routing

| Root Cause Area | Agent | Purpose |
|----------------|-------|---------|
| Renderer UI, components, signals, feature services | `angular-specialist` | Renderer fixes |
| Main process, native OS, window management | `electron-specialist` | Main process fixes |
| IPC channels, preload, bridge service | `ipc-architect` | IPC and channel fixes |
| Database/storage | `schema-designer` | Storage fixes |
| Test cases | `test-planner` | Test generation |
| Anything else | `code-writer` | Framework-free code in `src/core/`, scripts, config |

**Prefer the specialists above for fix work in this variant's domain.** `code-writer` remains
available from the base layer for generic code that none of them covers - route there only
when no specialist fits.
