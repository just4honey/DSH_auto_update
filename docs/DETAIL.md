# Self-improvement loop

The bundle turns work history into reviewable improvements without letting the
agent rewrite its own instructions silently.

## What it does

1. **Observes** finished episodes: a correction, an unclear explanation, a
   rework, a failed check, or a long stretch of work.
2. **Proposes** candidates into an inbox: a rule, a procedure, a decision, or a
   simplification, each with the evidence it came from and a diff.
3. **Applies** an accepted candidate as a file change plus a git commit, so the
   rollback is one command.
4. **Measures** task outcomes (accepted, reworked, retried, cost) and reports a
   weekly summary.
5. **Stops** background work when the monthly budget is spent.

## What it never does

- It never edits `AGENTS.md`, a skill, or a permission setting without an
  explicit approval recorded in the chat.
- It never writes outside `$DSH_HOME/<dataDir>` and the core rules directory.
- It never changes its own restrictions or budget.

## Where data lives

| Path | Contents |
|---|---|
| `decisions/` | Decision records with provenance and supersede chains |
| `inbox/` | Candidates waiting for approval |
| `journal/` | One record per task, plus background usage |
| `index.db` | Derived search index; safe to delete |
| `state.json` | Counters and timestamps |

## Limitations

- Search falls back to keyword-only when the local embedding model is not
  available.
- Task boundaries are derived from session events, so a task that spans several
  sessions is counted per session.
