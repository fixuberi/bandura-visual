---
name: bug-workflow
description: Orchestrate bug investigation and fix delivery for Angular + Electron desktop applications
---

# Bug Workflow Task (Angular + Electron Variant)

Structured workflow for bug investigation and resolution in Angular + Electron applications, with awareness of the renderer (`src/app/`), the IPC bridge and the main process (`electron/`).

## Operations

### `investigate`

Full bug investigation workflow.

**Inputs:**
- `description`: Bug description
- `linearIssue`: Task management issue ID (optional)
- `affectedFiles`: Known affected files (optional)
- `reproSteps`: Reproduction steps (optional)

**Steps:**
1. **Triage Phase:**
   - Categorize severity: Critical / High / Medium / Low
   - Identify affected process (renderer, main, or IPC)
   - Check whether it reproduces under `ng serve` (renderer only) or only in Electron
   - Assess platform specificity (macOS, Windows, Linux)
   - Check for workarounds
   - If issue provided, fetch full details via `mcp-sync`

2. **Investigation Phase:**
   - Invoke `context-loader.loadForBug` to gather context
   - Analyze suspected code paths in affected process
   - Check for common Angular + Electron issues:
     - View not updating: state outside signals under zoneless, or a bridge callback writing plain fields
     - `effect()` loops or signals copied by effects
     - Bridge missing (`window.<bridge>` undefined) under `ng serve` or in specs
     - IPC listeners not removed (no `DestroyRef` cleanup)
     - Routing or asset paths broken under `file://` in the packaged app
     - Context isolation violations
     - Memory leaks (renderer or main)
     - Native API errors (platform-specific)
   - Review recent changes (git blame/log)
   - Document minimal reproduction steps

3. **Root Cause Analysis:**
   - Trace issue to source process and module
   - Classify issue type (see table below)
   - Assess security implications

4. **Approval Checkpoint:**
   - Present findings summary
   - Proposed fix approach with process identification
   - Risk assessment
   - Wait for user confirmation

5. **Fix Phase (after approval):**
   - Route to appropriate specialist agent:
     - Renderer issues -> `angular-specialist`
     - IPC / preload / bridge service issues -> `ipc-architect`
     - Main process / native / window issues -> `electron-specialist`
     - Framework-free `src/core/` code -> `code-writer`
   - Add a failing spec first where the bug is reachable from `ng test`
   - Generate fix code
   - Include defensive improvements

6. **Verification Phase:**
   - Run `/RunElectronTests all`
   - Check for regression risks
   - Note platform-specific verification needs

7. **Delivery Phase:**
   - Update task management issue via `mcp-sync`
   - Update session state
   - Generate fix summary

**Outputs:**
```json
{
  "bug": {
    "description": "Window state not restored on restart",
    "severity": "Medium",
    "process": "main"
  },
  "investigation": {
    "rootCause": "Window bounds saved on 'closed', after the window is destroyed",
    "issueType": "native_api_misuse",
    "affectedFiles": [...],
    "platforms": ["all"]
  },
  "fix": {
    "approach": "Save window bounds on 'close' before the window is destroyed",
    "filesModified": [...],
    "agent": "electron-specialist"
  },
  "status": "fixed|investigating|blocked"
}
```

### `triage`

Quick triage without full investigation.

**Inputs:**
- `description`: Bug description
- `linearIssue`: Issue ID (optional)

**Steps:**
1. Categorize severity
2. Identify affected process
3. Assess platform specificity
4. Recommend priority

### `analyzeOnly`

Root cause analysis without fix generation.

**Inputs:**
- `description`: Bug description
- `affectedFiles`: Files to analyze

**Steps:**
1. Run investigation phase
2. Run root cause analysis
3. Return analysis without fix

## Issue Type Classification (Angular + Electron Specific)

| Type | Description | Typical Agent |
|------|-------------|---------------|
| `change_detection` | View not updating, `ExpressionChanged...` errors, effect loops | `angular-specialist` |
| `renderer_error` | Angular runtime error, injector/provider error, template error | `angular-specialist` |
| `ipc_failure` | Channel missing, wrong payload, bridge and preload out of sync | `ipc-architect` |
| `memory_leak` | Process memory growth, listeners not removed | `angular-specialist` / `electron-specialist` |
| `native_api_misuse` | Wrong native API usage | `electron-specialist` |
| `security_issue` | Context isolation violation, Node access from the renderer | `electron-specialist` |
| `build_issue` | Packaging/installer problem, blank window when packaged | `electron-specialist` |
| `platform_specific` | OS-specific behavior | `electron-specialist` |

## Agent Routing

| Root Cause Area | Agent | Purpose |
|----------------|-------|---------|
| Renderer UI, components, signals, feature services | `angular-specialist` | Renderer fixes |
| IPC channels, preload, bridge service | `ipc-architect` | IPC fixes |
| Main process, native OS, windows | `electron-specialist` | Main process fixes |
| Database/storage | `schema-designer` | Storage fixes |
| Test cases | `test-planner` | Test generation |
| Anything else | `code-writer` | Framework-free code in `src/core/`, scripts, config |

**Prefer the specialists above for fix work in this variant's domain.** `code-writer` remains
available from the base layer for generic code that none of them covers - route there only
when no specialist fits.

## Dependencies

- **context-loader**: For bug context
- **mcp-sync**: For task management updates
- **session-management**: For state updates

## Git Integration

Bug fixes follow this branch convention:
- Branch: `fix/{issue-id}-{short-description}`
- Commit: `fix({scope}): {description}`
- PR title: `Fix: {description} (#{issue-id})`
