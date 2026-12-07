/**
 * dsh-selflearn — the self-improvement loop for DeepSeek Harness.
 *
 * M0: diagnostic tool. M1: decision store. M2: task journal and metrics.
 * M3: keyword search. M4: background review, candidate inbox, monthly budget.
 *
 * Every registration is owned by the plugin's effect, so unloading the bundle
 * removes it. The search index is a projection of the Markdown stores: deleting
 * it loses nothing.
 */
import { readFileSync } from 'node:fs'
import { appendFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { defineTool } from '@deepseek-ai/dsh-tools'

import { loadConfig } from './lib/config.js'
import { resolvePaths } from './lib/paths.js'
import { buildStatus } from './lib/status.js'
import { listDecisions, writeDecision } from './lib/decisions.js'
import { appendTask, makeTaskRecord, readTasks, withinDays } from './lib/journal.js'
import { summarize } from './lib/metrics.js'
import { areaOf } from './lib/area.js'
import { countDocs, countVectors, looksLikeIdentifier, openIndex, searchKeyword, searchVectors } from './lib/search/db.js'
import { reindex, syncIndex, syncVectors } from './lib/search/indexer.js'
import { createEmbedder, defaultCacheDir } from './lib/search/embed.js'
import { buildContextText, selectContext } from './lib/context.js'
import { fuse } from './lib/search/fusion.js'
import { archiveCandidate, listCandidates, readCandidate, rejectCandidate, writeCandidate } from './lib/candidates.js'
import { applyCandidate } from './lib/apply.js'
import { ensureDir, readFileOrEmpty, writeFileAtomic } from './lib/fsx.js'
import { budgetState, readUsage, recordUsage } from './lib/budget.js'
import { contentText, looksLikeCorrection, runReview } from './lib/review.js'
import { RECURRING_TITLE, isDue, recurringPrompt, recurringRrule } from './lib/maintenance.js'

export const name = 'selflearn'
export const inject = ['tools', 'subagents', 'systemPrompt']

/** Package version, read once so the status tool never guesses. */
const VERSION = JSON.parse(
  readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf8'),
).version

/**
 * Build the model-facing tools for one plugin instance.
 * @param {object} deps - plugin state and services.
 * @returns {object[]} tool definitions.
 */
function buildTools(deps) {
  const { config, paths, index, startActivation, reviewNow, getEmbedder, refreshContexts } = deps
  const json = {
    schema: { type: 'string' },
    render: (_args, value) => [{ type: 'text', text: value }],
  }

  return [
    defineTool({
      name: 'selflearn_status',
      description:
        'Report the dsh-selflearn version, its data directories and the state of the self-improvement loop.',
      parameters: {},
      output: json,
      async execute() {
        return JSON.stringify(buildStatus({ version: VERSION, config, paths }), null, 2)
      },
    }),
    defineTool({
      name: 'selflearn_remember',
      description:
        'Record a decision — what was chosen, why, and which alternatives were rejected — so a later session does not re-open it.',
      parameters: {
        title: { type: 'string', required: true, description: 'Short decision title' },
        body: {
          type: 'string',
          required: true,
          description: 'What was decided, why, and what was rejected',
        },
        area: {
          type: 'string',
          description: 'Area id such as core, work, bpmn, products, personal or harness',
        },
        evidence: {
          type: 'string',
          description: 'Comma-separated references, for example "session:abc,task:1733"',
        },
        supersedes: { type: 'string', description: 'Id of the decision this one replaces' },
        strength: {
          type: 'string',
          description:
            'decision (default) can be re-opened by new evidence; constraint changes only with an explicit approval',
        },
      },
      output: json,
      async execute(args) {
        try {
          const record = await writeDecision(paths.decisions, {
            title: args.title,
            body: args.body,
            area: args.area,
            evidence:
              typeof args.evidence === 'string'
                ? args.evidence.split(',').map((item) => item.trim()).filter(Boolean)
                : [],
            supersedes: args.supersedes,
            provenance: 'agent',
            strength: args.strength,
          })
          refreshContexts().catch(() => {})
          return JSON.stringify({ ok: true, id: record.id, strength: record.strength, path: record.path })
        } catch (error) {
          return JSON.stringify({
            ok: false,
            error: error.code ?? 'error',
            message: error.message,
            existingId: error.existingId,
          })
        }
      },
    }),
    defineTool({
      name: 'selflearn_metrics',
      description:
        'Summarize the task journal: acceptance, rework, tool calls, retries and questions per task over the last days.',
      parameters: { days: { type: 'number', description: 'Window in days; defaults to 7' } },
      output: json,
      async execute(args) {
        const days = Number.isFinite(args.days) && args.days > 0 ? args.days : 7
        const records = withinDays(await readTasks(paths.tasks), days)
        return JSON.stringify(
          {
            windowDays: days,
            ...summarize(records),
            budget: budgetState({ config, usage: await readUsage(paths.usage) }),
            note: 'accepted = default means the task closed without a correction; it is not the same evidence as an explicit acceptance',
          },
          null,
          2,
        )
      },
    }),
    defineTool({
      name: 'selflearn_search',
      description:
        'Search recorded decisions and past task episodes. Identifier-like queries (codes, paths, quoted phrases) go to the keyword stream first.',
      parameters: {
        query: { type: 'string', required: true, description: 'What to look for' },
        limit: { type: 'number', description: 'Maximum hits; defaults to 8' },
        area: { type: 'string', description: 'Restrict hits to one area' },
      },
      output: json,
      async execute(args) {
        const db = index()
        const query = String(args.query ?? '')
        const limit = Number.isInteger(args.limit) && args.limit > 0 ? args.limit : 8
        const identifier = looksLikeIdentifier(query)
        const keyword = searchKeyword(db, query, { limit: 32, area: args.area })

        let vector = []
        let embedderError = null
        if (config.search.enabled === true && countVectors(db) > 0) {
          const embedder = getEmbedder()
          const vectors = await embedder.embed([query])
          if (vectors === null) embedderError = embedder.error()
          else if (vectors[0] !== undefined) {
            vector = searchVectors(db, vectors[0], { limit: 32, area: args.area, model: embedder.model })
          }
        }

        const hits = fuse({ keyword, vector, alpha: config.search.alpha, limit, identifier })
        return JSON.stringify(
          {
            query,
            mode: vector.length > 0 ? 'hybrid' : 'keyword-only',
            identifier,
            hits,
            keywordHits: keyword.length,
            vectorHits: vector.length,
            vectors: countVectors(db),
            total: countDocs(db),
            embedderError: embedderError ?? undefined,
            empty: countDocs(db) === 0 ? 'index is empty; call selflearn_reindex' : undefined,
          },
          null,
          2,
        )
      },
    }),
    defineTool({
      name: 'selflearn_reindex',
      description:
        'Rebuild the search index from decision files and the task journal. The index is derived, so this is always safe.',
      parameters: {
        mode: { type: 'string', description: 'rebuild (drop and refill) or sync (incremental)' },
      },
      output: json,
      async execute(args) {
        const db = index()
        const mode = args.mode === 'rebuild' ? 'rebuild' : 'sync'
        const result =
          mode === 'rebuild' ? await reindex(db, { paths }) : await syncIndex(db, { paths })
        const vectors =
          config.search.enabled === true
            ? await syncVectors(db, { embedder: getEmbedder() })
            : { embedded: 0, failed: false, skipped: true }
        return JSON.stringify({ mode, ...result, vectors }, null, 2)
      },
    }),
    defineTool({
      name: 'selflearn_apply',
      description:
        'Apply an inbox candidate: write a rule into the plugin-owned block and commit it, stage a procedure, or record a decision. A dry run shows the resulting file without touching it.',
      parameters: {
        id: { type: 'string', required: true, description: 'Candidate id from selflearn_inbox' },
        dryRun: { type: 'boolean', description: 'Show the change without writing or committing' },
      },
      output: json,
      async execute(args) {
        const candidate = await readCandidate(paths.inbox, String(args.id ?? ''))
        if (candidate === null) return JSON.stringify({ ok: false, error: 'not-found' })

        if (candidate.kind === 'decision') {
          try {
            const record = await writeDecision(paths.decisions, {
              title: candidate.title ?? 'decision',
              body: candidate.body ?? '',
              area: candidate.scope,
              evidence: candidate.evidence ?? [],
              provenance: 'agent',
            })
            if (args.dryRun !== true) await archiveCandidate(paths.inbox, candidate.id, 'applied')
            return JSON.stringify({ ok: true, kind: 'decision', id: record.id, dryRun: args.dryRun === true }, null, 2)
          } catch (error) {
            return JSON.stringify({ ok: false, error: error.message })
          }
        }

        let outcome
        try {
          outcome = await applyCandidate({
            candidate,
            deps: { paths, areas: config.areas },
            dryRun: args.dryRun === true,
          })
        } catch (error) {
          return JSON.stringify({ ok: false, error: error.message })
        }

        if (args.dryRun !== true && outcome.ok) {
          await archiveCandidate(paths.inbox, candidate.id, 'applied')
          const line = `- ${new Date().toISOString()} ${candidate.id} ${candidate.kind} ${candidate.title ?? ''}\n`
          await ensureDir(paths.root)
            .then(() => appendFile(path.join(paths.root, 'CHANGELOG.md'), line, 'utf8'))
            .catch(() => {})
        }
        return JSON.stringify(outcome, null, 2)
      },
    }),
    defineTool({
      name: 'selflearn_review',
      description:
        'Run the background review over the current episode and put any proposals into the inbox. Normally runs on its own after a correction.',
      parameters: {},
      output: json,
      async execute(_args, exec) {
        const agent = exec?.agent ?? null
        if (agent === null) return JSON.stringify({ ok: false, reason: 'no-agent' })
        const outcome = await reviewNow(agent, { manual: true })
        return JSON.stringify(outcome, null, 2)
      },
    }),
    defineTool({
      name: 'selflearn_inbox',
      description:
        'List, show or reject improvement candidates. Nothing is applied here; applying is a separate, explicit step.',
      parameters: {
        action: { type: 'string', description: 'list (default), show or reject' },
        id: { type: 'string', description: 'Candidate id for show or reject' },
      },
      output: json,
      async execute(args) {
        const action = args.action ?? 'list'
        if (action === 'list') {
          const candidates = await listCandidates(paths.inbox)
          return JSON.stringify({ count: candidates.length, candidates }, null, 2)
        }
        if (typeof args.id !== 'string') return JSON.stringify({ ok: false, error: 'id-required' })
        if (action === 'show') {
          const candidate = await readCandidate(paths.inbox, args.id)
          return JSON.stringify(candidate ?? { ok: false, error: 'not-found' }, null, 2)
        }
        if (action === 'reject') {
          const archived = await rejectCandidate(paths.inbox, args.id)
          return JSON.stringify(archived === null ? { ok: false, error: 'not-found' } : { ok: true, archived })
        }
        return JSON.stringify({ ok: false, error: 'unknown-action' })
      },
    }),
    defineTool({
      name: 'selflearn_context',
      description:
        'Show the decision block that would be injected into a session in the given area: constraints first, then revisable decisions, with the review rule.',
      parameters: {
        area: { type: 'string', description: 'Area id; defaults to core' },
      },
      output: json,
      async execute(args) {
        const area = typeof args.area === 'string' && args.area !== '' ? args.area : 'core'
        const decisions = await listDecisions(paths.decisions)
        const selection = selectContext(decisions, area)
        return JSON.stringify(
          { area, ...selection, text: buildContextText(selection, area) },
          null,
          2,
        )
      },
    }),
  ]
}

/**
 * Extract the owning agent from an event payload.
 * @param {unknown} payload - event payload.
 * @returns {{id: string, session?: object}|null} the agent when recognized.
 */
function agentOf(payload) {
  if (!payload || typeof payload !== 'object') return null
  const candidate = payload.agent ?? payload
  if (candidate && typeof candidate.id === 'string' && candidate.session) return candidate
  return null
}

/**
 * Read the session working directory from an agent.
 * @param {{session?: {meta?: {cwd?: string}, header?: {cwd?: string}}}} agent - agent handle.
 * @returns {string|undefined} absolute cwd when known.
 */
function cwdOf(agent) {
  return agent?.session?.meta?.cwd ?? agent?.session?.header?.cwd
}

/**
 * Cordis plugin entry.
 * @param {import('@deepseek-ai/cordis').Context} ctx - owning context.
 * @param {unknown} rawConfig - the patch row config.
 */
export function apply(ctx, rawConfig) {
  const config = loadConfig(rawConfig)
  const paths = resolvePaths(config)

  const counters = new Map()
  let db = null
  let embedder = null
  const getEmbedder = () => {
    if (embedder === null) {
      embedder = createEmbedder({
        model: config.search.model,
        cacheDir: defaultCacheDir(paths.models),
      })
    }
    return embedder
  }
  const index = () => {
    if (db === null) db = openIndex(paths.index)
    return db
  }

  /** Prompt blocks per area, rebuilt when decisions change. */
  let contextByArea = new Map()

  /**
   * Rebuild the per-area prompt blocks from the decision store.
   * @returns {Promise<void>} resolves when the cache is replaced.
   */
  async function refreshContexts() {
    try {
      const decisions = await listDecisions(paths.decisions)
      const next = new Map()
      for (const area of ['unknown', ...Object.keys(config.areas)]) {
        next.set(area, buildContextText(selectContext(decisions, area), area))
      }
      contextByArea = next
    } catch {
      // A broken decision file must not break prompt assembly.
    }
  }

  /** AbortController per review run, so a stalled child cannot leak. */
  const controllers = new Set()

  const startActivation = (request) => {
    const service = ctx.subagents ?? ctx.subagent
    if (service === undefined || typeof service.startActivation !== 'function') {
      throw new Error('subagent service is not available')
    }
    if (request.signal !== undefined) return service.startActivation(request)
    const controller = new AbortController()
    controllers.add(controller)
    const timeout = setTimeout(() => controller.abort(), 120000)
    if (typeof timeout.unref === 'function') timeout.unref()
    return service.startActivation({ ...request, signal: controller.signal })
  }

  /** Recent decision titles, used to stop the reviewer repeating itself. */
  async function recentDecisions() {
    return (await listDecisions(paths.decisions)).slice(-10).map((record) => record.title)
  }

  /** Last human message text in the current session. */
  function lastUserText(agent) {
    const messages = agent?.session?.deriveMessages?.() ?? []
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index]?.role === 'user') return contentText(messages[index])
    }
    return ''
  }

  /** Count review runs recorded today. */
  async function reviewsToday(usage, now) {
    const day = now.toISOString().slice(0, 10)
    return usage.filter((record) => record.kind === 'review' && String(record.ts ?? '').startsWith(day)).length
  }

  /**
   * Run one review and record its cost. Never throws to the caller.
   * @param {object} agent - the agent to review.
   * @param {{manual?: boolean}} [options] - manual runs skip the frequency caps.
   * @returns {Promise<object>} outcome.
   */
  async function reviewNow(agent, options = {}) {
    try {
      const now = new Date()
      const usage = await readUsage(paths.usage)
      const budget = budgetState({ config, usage, date: now })
      if (budget.state === 'stop' && options.manual !== true) {
        return { ok: false, reason: 'budget-exhausted', budget }
      }
      if (options.manual !== true) {
        if ((await reviewsToday(usage, now)) >= config.review.maxPerDay) {
          return { ok: false, reason: 'daily-limit' }
        }
      }

      const area = areaOf(cwdOf(agent), config.areas)
      const outcome = await runReview({
        agent,
        config,
        area,
        decisions: await recentDecisions(),
        startActivation,
        writeCandidate: (raw) =>
          writeCandidate(paths.inbox, raw, { evidence: [`session:${agent.id}`] }, now),
        now,
      })

      if (outcome.ok) {
        await recordUsage(paths.usage, {
          kind: 'review',
          costCny: config.review.costCny,
          now,
        })
      }
      return { ...outcome, area }
    } catch (error) {
      return { ok: false, reason: `error: ${error?.message ?? error}` }
    }
  }

  /**
   * Rebuild the derived index and embed what is new. Runs at most once a day
   * and never touches the stores themselves.
   */
  async function maintenanceTick() {
    try {
      const state = JSON.parse((await readFileOrEmpty(paths.state)) || '{}')
      if (!isDue(state.lastMaintenance, new Date())) return
      const db = index()
      await syncIndex(db, { paths })
      if (config.search.enabled === true) await syncVectors(db, { embedder: getEmbedder() })
      await writeFileAtomic(
        paths.state,
        JSON.stringify({ ...state, lastMaintenance: new Date().toISOString() }, null, 2),
      )
    } catch {
      // Maintenance is best-effort; a failure must never affect the session.
    }
  }

  /**
   * Keep exactly one recurring improvement session scheduled.
   * @returns {Promise<{exists?: boolean, created?: boolean, skipped?: boolean, error?: string}>} outcome.
   */
  async function ensureRecurringSession() {
    if (config.recurring.enabled !== true) return { skipped: true }
    const schedule = typeof ctx.get === 'function' ? ctx.get('schedule') : undefined
    if (schedule === undefined) return { skipped: true }
    try {
      const listed = await schedule.list({ active: true })
      const tasks = Array.isArray(listed)
        ? listed
        : Array.isArray(listed?.items)
          ? listed.items
          : (listed?.tasks ?? [])
      if (tasks.some((task) => task?.title === RECURRING_TITLE)) return { exists: true }
      await schedule.create({
        title: RECURRING_TITLE,
        prompt: recurringPrompt(config.recurring.intervalDays),
        timing: { kind: 'rrule', rrule: recurringRrule(config.recurring) },
        target: { kind: 'new_once' },
      })
      return { created: true }
    } catch (error) {
      return { error: String(error?.message ?? error) }
    }
  }

  ctx.effect(() => {
    const disposers = buildTools({
      config,
      paths,
      index,
      startActivation,
      reviewNow,
      getEmbedder,
      refreshContexts,
    }).map(
      (definition) => ctx.tools.register(definition),
    )
    refreshContexts().catch(() => {})

    const timer = setInterval(() => {
      maintenanceTick().catch(() => {})
      refreshContexts().catch(() => {})
    }, 60 * 60 * 1000)
    if (typeof timer.unref === 'function') timer.unref()
    ensureRecurringSession().catch(() => {})
    return () => {
      clearInterval(timer)
      for (const dispose of sectionDisposers.values()) {
        if (typeof dispose === 'function') dispose()
      }
      sectionDisposers.clear()
      for (const dispose of disposers) {
        if (typeof dispose === 'function') dispose()
      }
      if (db !== null) {
        db.close()
        db = null
      }
    }
  })

  /** Section disposers for live agents, so a scope can be cleaned explicitly. */
  const sectionDisposers = new Map()

  ctx.on('agent/created', async (payload) => {
    const agent = agentOf(payload)
    if (agent === null) return
    if (agent.session?.header?.origin === 'subagent') return
    if (typeof agent.ctx?.systemPrompt?.section !== 'function') return
    await refreshContexts()
    const area = areaOf(cwdOf(agent), config.areas)
    const text = contextByArea.get(area) ?? ''
    if (text === '') return
    try {
      const dispose = agent.ctx.systemPrompt.section({
        name: 'selflearn-context',
        order: 3500,
        text,
      })
      sectionDisposers.set(agent.id, dispose)
    } catch {
      // A prompt section cannot be registered twice; the first one wins.
    }
  })

  ctx.on('agent/disposed', (payload) => {
    const agent = agentOf(payload) ?? payload
    const id = agent?.id
    if (typeof id !== 'string') return
    const dispose = sectionDisposers.get(id)
    sectionDisposers.delete(id)
    if (typeof dispose === 'function') {
      try {
        dispose()
      } catch {}
    }
  })

  ctx.on('tools/result', (exec) => {
    const agent = agentOf(exec)
    const id = agent?.id ?? exec?.agentId
    if (typeof id !== 'string') return
    const now = new Date()
    let counter = counters.get(id)
    if (counter === undefined) {
      counter = { toolCalls: 0, retries: 0, questions: 0, start: now.toISOString(), cwd: cwdOf(agent) }
      counters.set(id, counter)
    }
    counter.toolCalls += 1
    if (exec?.name === 'ask_user_question') counter.questions += 1
  })

  ctx.on('agent/turn-stopping', (payload) => {
    const agent = agentOf(payload)
    if (agent === null) return
    const counter = counters.get(agent.id)
    if (counter === undefined) return
    counters.delete(agent.id)
    if (counter.toolCalls === 0) return

    const record = makeTaskRecord({
      sessionId: agent.session?.id ?? agent.id,
      area: areaOf(counter.cwd, config.areas),
      cwd: counter.cwd,
      start: counter.start,
      end: new Date().toISOString(),
      counters: counter,
    })
    appendTask(paths.tasks, record).catch(() => {})

    if (config.review.enabled !== true) return
    const corrected = looksLikeCorrection(lastUserText(agent))
    const longEnough = counter.toolCalls >= config.review.minTurns
    if (!corrected && !longEnough) return
    reviewNow(agent).catch(() => {})
  })
}
