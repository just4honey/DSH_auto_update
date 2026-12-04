# dsh-selflearn

Self-improvement loop for [DeepSeek Harness](https://github.com/just4honey/DSH_auto_update).

The bundle watches finished episodes, turns repeat mistakes into reviewable
candidates, applies accepted changes as a diff plus a commit, records task
metrics and keeps a monthly budget for background work.

Design: [`docs/design/2026-12-04-agent-self-improvement-design.md`](docs/design/2026-12-04-agent-self-improvement-design.md).

## Status

Milestone 0: package skeleton and the `selflearn_status` diagnostic tool.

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

## Tools

- `selflearn_status` — version, data paths and which of them already exist.

## Test

```
npm test
```
