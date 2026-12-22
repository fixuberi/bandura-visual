---
description: Start an engineering session with context and task loading
---

# StartSession

Start a new engineering session by loading project context and active tasks.

## Arguments

- `focus`: Optional session focus (`feature` | `bug` | `refactor` | `maintenance` | `debt`). See "Focus modes" below.

## Capacity

Solo developer, evenings and weekends, about 3–4 hours per session. Plan only what fits; if the recommended task is bigger, say which part fits today and list the rest under "Next".

## Focus modes

Focus changes which issue is recommended and what extra context is shown. The Active Issues list is the same for every focus.

| Focus | Rank first | Also show |
|-------|-----------|-----------|
| `feature` | Feature and enhancement issues | The story's plan folder in `.claude/new-feature-planning/` |
| `bug` | Bug issues, then anything blocked | Commits from the last 10 that touch the affected area |
| `refactor` | Refactor and tech-debt issues | Files the issue names |
| `maintenance` | Follow-ups, dependency and backlog issues | Uncommitted changes, local branches already merged into `main` |
| `debt` | The top 3 debt items by impact ÷ effort (see "Debt focus") | The debt table |
| none | Highest-priority in-progress or unblocked issue | Nothing extra |

### Debt focus

An assessment session: no code changes. Collect debt from:

- `TODO` / `FIXME` / `HACK` in `src/` and `electron/`
- Deferred or "later" items and unanswered critic objections in `.claude/new-feature-planning/*/`
- The "Technical Debt" section of `docs/planning/CURRENT-STATE.md` (the project's known issues)
- "Carried Over" and "Handoff Notes" in the last 3 `docs/planning/session-summary-*.md`
- Open Linear BV issues labeled `refactor` or `tech-debt`

Show one table, one row per item; merge duplicates across sources:

| Item | Source (`file:line` or doc) | Impact (H/M/L) | Effort (S/M/L) | Risk if left |
|------|-------------------------------|----------------|----------------|--------------|

Recommend the top 3 by impact ÷ effort. First task: confirm the top 3 with me, then create Linear issues for them.

## Execution

### Step 1: Gather context (single parallel batch)

Make ALL of these calls simultaneously in one tool-call round:

1. **Read** `/docs/planning/session-state.json` — previous session state
2. **Read** `/docs/planning/CURRENT-STATE.md` — project status summary
3. **Run** `git log --oneline -10` — recent commits
4. **Run** `git status` — working tree state
5. **Query task management** for issues assigned to me in the configured project (use project/team filters from CLAUDE.md)
6. **Run** version check (include in the same parallel batch):
   ```bash
   LOCAL=$(cat .claude/VERSION 2>/dev/null || echo "unknown"); REMOTE=$(curl -sf --max-time 2 https://raw.githubusercontent.com/svitla-internal/claude-workflow/main/base/VERSION || echo ""); echo "$LOCAL|$REMOTE"
   ```
7. **Only for `focus="debt"`:** in the same batch, grep `TODO|FIXME|HACK` in `src/` and `electron/`, grep `later|deferred|defer|objection` in `.claude/new-feature-planning/*/`, read the last 3 session summaries, and query Linear for open BV issues labeled `refactor` or `tech-debt`

> If `session-state.json` does not exist, skip it — you will create one at the end.

### Step 2: Display session summary

If the version check returned a remote version newer than the local version, include this at the top of the summary:
```
> Workflow update available: {local} → {remote}. Run `/claude-workflow:update` to update.
```
If the curl failed or versions match, show nothing — do not mention versions.

Combine the results into a single summary. Format:

```
## Session Started

**Date:** YYYY-MM-DD | **Branch:** {branch} | **Focus:** {focus or "general"}

### Previous Session (carried over from session-state.json)
- Last: {session.endedAt or session.startedAt} — focus: {session.focus}
- Completed: {work.completed[] as "title (issueId)"}
- In progress / carried over: {work.inProgress[] as "title (issueId)"}
- Blocked: {work.blocked[] as "title (issueId) — reason"}
- Open blockers: {blockers[] as "description (issueId)"}
- Recent decisions: {decisions[].description}
- Notes: {notes[]}

### Active Issues (from task management)

| Priority | ID | Title | State |
|----------|----|-------|-------|
| ... | ... | ... | ... |

### Recommended First Task
{Pick by the focus ranking above. With no focus, use work.currentTask from session-state if set (with its issueId), otherwise the highest-priority in-progress or unblocked issue.}
- Fits the session? {estimate vs capacity; if not, the part that fits today}
- Next: {what is left, if split}
- Focus extras: {the "Also show" items for this focus}

### Working Tree
{Clean or summary of uncommitted changes}
```

### Step 3: Write session plan file

Write the displayed summary to `/docs/planning/session-plan-YYYY-MM-DD.md` so it is available as a human-readable reference during the session. This file is cleaned up by `/EndSession`.

### Step 4: Update session state

Update `/docs/planning/session-state.json` with:
- `session.id` (format: `session-YYYY-MM-DD-HHMM`)
- `session.startedAt` timestamp, `session.status: "active"`, and `session.focus` if provided
- **Preserve the carried-over handoff fields** from the previous state so nothing is lost between sessions: `work` (`currentTask`, `inProgress`, `completed`, `blocked` — including each task's `issueId` ticket key), the top-level `blockers`, `decisions`, and `notes`
- Update `mcpConnections` based on whether the Step 1 task-management query succeeded
- Refresh the cached project context — `project`, `integrations`, and `testAccounts` — from `.claude/settings.json` / `CLAUDE.md` when available, otherwise preserve the previously cached values so the session has them available offline (store only non-secret references in `testAccounts` — no passwords or tokens)

## What NOT to Do

These are the specific anti-patterns that cause slow execution:

- **Do NOT spawn subagents or invoke task definitions** — use direct tool calls only
- **Do NOT verify MCP connections separately** — the task management query IS the verification; if it works, the connection is healthy
- **Do NOT read CLAUDE.md** — it is already loaded in your system context
- **Do NOT scan .claude/commands/, .claude/tasks/, or .claude/agents/** — not needed for session start
- **Do NOT read package.json** or check framework versions
- **Do NOT update CURRENT-STATE.md** — that happens at `/EndSession`
- **Do NOT run `gh auth status`** — unnecessary verification

### In `debt` focus

- **Do NOT fix anything** — no edits, branches or commits; only collect, rank and ask
- **Do NOT touch `engines/` or `spikes/`** — don't scan them for debt either

## Output Files

- `/docs/planning/session-plan-YYYY-MM-DD.md` (human-readable session plan, deleted by `/EndSession`)
- `/docs/planning/session-state.json` (updated with new session)

## Error Handling

- If task management query fails: display the error, continue with local state only, note "Task management: offline" in the summary
- If session-state.json is missing: create a minimal one from CLAUDE.md project metadata
- If CURRENT-STATE.md is missing: skip the "Previous Session" section

### Ask, don't guess

Show the summary first, then ask one short question at the end. Do not pick an answer silently:

- **Unknown `focus` value:** list the modes and ask which one is meant
- **Two items tie in the ranking:** show both and ask which goes first
- **Never create Linear issues without my confirmation** — show the top 3 and wait for an explicit yes

## Example

```
/StartSession focus="feature"
/StartSession focus="debt"
```

## Related

- `/EndSession` - Close session with handoff notes and state updates
- `/SessionStatus` - Check state without modification
- `/SyncLinear` - Sync with task management manually
- `/SetupProjectMeta` - Configure project integrations (run once per project)
