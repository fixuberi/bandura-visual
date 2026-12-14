---
name: feature-workflow
description: Orchestrate feature implementation for Angular + Electron desktop applications using specialist agents
---

# Feature Workflow Task (Angular + Electron Variant)

End-to-end orchestration for feature implementation in Angular + Electron applications, coordinating the Angular renderer (`src/app/<feature>/`), framework-free code (`src/core/`), the IPC bridge and the main process (`electron/`).

## Operations

### `implement`

Full feature implementation workflow.

**Inputs:**
- `feature`: Feature name or description
- `linearIssue`: Optional task management issue ID
- `stack`: Technology requirements (e.g., `["native", "ui", "database"]`)
- `skipSpec`: Skip spec generation if already exists (default: false)

**Steps:**
1. **Discovery Phase:**
   - Invoke `requirement-discovery.discover(query: feature)`
   - Invoke `context-loader.loadForFeature(featureName: feature)`
   - If issue provided, fetch full details

2. **Specification Phase (unless skipSpec):**
   - Check for existing spec in `/docs/specs/`
   - If missing, generate feature specification:
     - Process split: what runs in the renderer, in `src/core/`, in the main process
     - Renderer design: feature folder, components, feature service, signal state
     - IPC channel design (if cross-process communication needed): bridge API additions
     - File structure plan
     - Native API requirements
   - Write spec to `/docs/specs/{feature-name}.md`

3. **Approval Checkpoint:**
   - Present specification summary
   - List files to create/modify (grouped: `src/app/`, `src/core/`, `electron/`)
   - Wait for user confirmation

4. **Implementation Phase:**
   - If `database` in stack:
     - Route to `schema-designer` agent for storage design
   - If IPC communication needed:
     - Route to `ipc-architect` agent for the bridge API type, handlers, preload and bridge service
   - Route to `electron-specialist` agent for:
     - Main process logic (window management, native APIs, app lifecycle, child processes)
   - Route to `angular-specialist` agent for:
     - Renderer components (via `/CreateComponent`), feature services, signal state, SCSS, specs
   - Route framework-free domain code in `src/core/` to `code-writer`
   - Collect generated code

5. **Integration Phase:**
   - Verify the bridge API type, preload and bridge service agree
   - Check security (context isolation, no Node/Electron imports in `src/`, components never read `window.<bridge>`)
   - Run `/RunElectronTests all`
   - Verify code aligns with spec

6. **Update Phase:**
   - Update task management issue with progress via `mcp-sync`
   - Update session state with completed work
   - Generate implementation summary

**Outputs:**
```json
{
  "feature": "File Drag-and-Drop Import",
  "status": "completed|partial|blocked",
  "specification": {
    "path": "/docs/specs/file-import.md",
    "generated": true
  },
  "implementation": {
    "filesCreated": [...],
    "filesModified": [...],
    "processes": ["main", "renderer"],
    "ipcChannels": ["file:import", "file:import-progress"]
  },
  "verification": {
    "rendererSpecs": "passed",
    "mainTypeCheck": "passed"
  },
  "nextSteps": [...]
}
```

### `plan`

Generate implementation plan without executing.

**Inputs:**
- `feature`: Feature name or description
- `linearIssue`: Optional issue ID

**Steps:**
1. Run discovery phase only
2. Generate specification
3. Create implementation plan with Angular/Electron routing
4. Return plan without executing

**Outputs:**
```json
{
  "feature": "File Import",
  "plan": {
    "phases": [
      {
        "name": "Storage",
        "tasks": [...],
        "agent": "schema-designer"
      },
      {
        "name": "IPC Bridge",
        "tasks": [...],
        "agent": "ipc-architect"
      },
      {
        "name": "Main Process",
        "tasks": [...],
        "agent": "electron-specialist"
      },
      {
        "name": "Renderer UI",
        "tasks": [...],
        "agent": "angular-specialist"
      }
    ],
    "estimatedFiles": 8,
    "dependencies": [...]
  }
}
```

### `resume`

Resume a partially completed feature.

**Inputs:**
- `feature`: Feature name
- `fromPhase`: Phase to resume from

**Steps:**
1. Load existing spec from `/docs/specs/`
2. Check session state for progress
3. Identify remaining work
4. Continue from specified phase

## Agent Routing

| Requirement Type | Agent | Input |
|------------------|-------|-------|
| Renderer UI (`src/app/`) | `angular-specialist` | Component spec, design, feature service |
| Main process, native OS, windows (`electron/`) | `electron-specialist` | Architecture requirements |
| IPC channels, preload, bridge service | `ipc-architect` | Channel spec, security requirements |
| Database/storage | `schema-designer` | Requirements, existing schema |
| Tests | `test-planner` | Implementation, acceptance criteria |
| Anything else | `code-writer` | Framework-free code in `src/core/`, scripts, config |

**Prefer the specialists above for implementation in this variant's domain.** `code-writer`
remains available from the base layer for generic code that none of them covers - route there
only when no specialist fits.

## Dependencies

- **requirement-discovery**: For requirements
- **context-loader**: For project context
- **mcp-sync**: For task management updates
- **session-management**: For state updates

## Agents Used

- **angular-specialist**: Renderer implementation
- **electron-specialist**: Main process implementation
- **ipc-architect**: IPC bridge design
- **schema-designer**: Database/storage design
- **code-writer**: Generic code outside the specialists' domains

## Approval Checkpoints

The workflow pauses for user approval at:
1. After specification generation
2. Before storage migrations
3. Before major file creation
