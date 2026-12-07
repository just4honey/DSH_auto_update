# dsh-selflearn

Self-improvement loop for [DeepSeek Harness](https://github.com/just4honey/DSH_auto_update).

The bundle watches finished episodes, turns repeat mistakes into reviewable
candidates, applies accepted changes as a diff plus a commit, records task
metrics and keeps a monthly budget for background work.

Design: [`docs/design/2026-12-04-agent-self-improvement-design.md`](docs/design/2026-12-04-agent-self-improvement-design.md).

## Status

Release 0.1.1: decision store, task journal and metrics, keyword and hybrid
search with local embeddings, background review, candidate inbox, apply with a
git commit, nightly maintenance and a weekly improvement session.

## Install

From the profile that should run the loop:

```
plugin_manager action=install_bundle target=<absolute path to this package>
```

The package is linked, not copied, so later edits take effect after a plugin
reload or a Harness restart. The profile installer does not install the
dependencies of a linked package: run `npm install` in this directory once, and
again whenever `dependencies` changes.

## Configuration

The row config accepts these keys; anything else is ignored with a warning:

| Key | Default | Meaning |
|---|---|---|
| `dataDir` | `selflearn` | Directory under `$DSH_HOME` holding all plugin data |
| `review.enabled` | `true` | Run the background review at all |
| `review.maxPerDay` | `2` | Hard cap on background reviews per day |
| `review.minTurns` | `3` | Minimum turns in an episode worth reviewing |
| `budget.monthlyCny` | `50` | Monthly cap for background work |
| `budget.warnAt` | `0.8` | Warn in the weekly session at this share |
| `search.enabled` | `true` | Keep a search index over decisions and episodes |
| `search.alpha` | `0.7` | Weight of the semantic stream in hybrid search |
| `search.model` | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` | Local embedding model |
| `journal.acceptAfterDays` | `7` | Days without edits before a task counts as accepted |
| `recurring.enabled` | `true` | Keep one recurring improvement session scheduled |
| `recurring.intervalDays` | `3` | Days between improvement sessions |
| `recurring.hour` / `recurring.minute` | `10` / `0` | Recurring session time |
| `recurring.timeZone` | `Europe/Moscow` | Zone for the recurring schedule |
| `review.costCny` | `0.05` | Recorded cost of one background review |
| `review.maxEpisodeChars` | `12000` | Transcript budget for one review |

## Tools

| Tool | Purpose |
|---|---|
| `selflearn_status` | Version, data paths and which of them already exist |
| `selflearn_remember` | Record a decision with provenance and supersede links |
| `selflearn_metrics` | Acceptance, rework, tool calls and budget for a window |
| `selflearn_search` | Hybrid search over decisions and past episodes |
| `selflearn_reindex` | Rebuild or sync the derived index and vectors |
| `selflearn_review` | Run the background review on the current episode |
| `selflearn_inbox` | List, show or reject candidates |
| `selflearn_apply` | Apply a candidate: rule block, staged skill or decision |

## Scripts

```
node scripts/init-core.mjs              # git + .gitignore + rules block in $DSH_HOME
node scripts/bootstrap-areas.mjs        # five working spaces with AGENTS.local.md
node scripts/purge-legacy-memory.mjs --confirm
node scripts/eval-search.mjs [queries.json]   # keyword vs vector vs hybrid MRR
```

## Test

```
npm test
```
