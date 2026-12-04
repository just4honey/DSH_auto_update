/**
 * dsh-selflearn — the self-improvement loop for DeepSeek Harness.
 *
 * M0 added the diagnostic tool, M1 the decision store, M2 the task journal and
 * metrics. Every registration is owned by the plugin's effect, so unloading the
 * bundle removes it.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { defineTool } from '@deepseek-ai/dsh-tools'

import { loadConfig } from './lib/config.js'
import { resolvePaths } from './lib/paths.js'
import { buildStatus } from './lib/status.js'
import { writeDecision } from './lib/decisions.js'
import { appendTask, makeTaskRecord, readTasks, withinDays } from './lib/journal.js'
import { summarize } from './lib/metrics.js'
import { areaOf } from './lib/area.js'

export const name = 'selflearn'
export const inject = ['tools']

/** Package version, read once so the status tool never guesses. */
const VERSION = JSON.parse(
  readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf8'),
).version

/**
 * Build the model-facing tools for one plugin instance.
 * @param {{config: object, paths: Record<string, string>}} deps - resolved plugin state.
 * @returns {object[]} tool definitions.
 */
function buildTools({ config, paths }) {
  return [
    defineTool({
      name: 'selflearn_status',
      description:
        'Report the dsh-selflearn version, its data directories and the state of the self-improvement loop.',
      parameters: {},
      output: {
        schema: { type: 'string' },
        render: (_args, value) => [{ type: 'text', text: value }],
      },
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
      },
      output: {
        schema: { type: 'string' },
        render: (_args, value) => [{ type: 'text', text: value }],
      },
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
          })
          return JSON.stringify({ ok: true, id: record.id, path: record.path })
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
      parameters: {
        days: { type: 'number', description: 'Window in days; defaults to 7' },
      },
      output: {
        schema: { type: 'string' },
        render: (_args, value) => [{ type: 'text', text: value }],
      },
      async execute(args) {
        const days = Number.isFinite(args.days) && args.days > 0 ? args.days : 7
        const records = withinDays(await readTasks(paths.tasks), days)
        return JSON.stringify(
          {
            windowDays: days,
            ...summarize(records),
            note: 'accepted = default means the task closed without a correction; it is not the same evidence as an explicit acceptance',
          },
          null,
          2,
        )
      },
    }),
  ]
}

/**
 * Extract the owning agent from an event payload, tolerating both shapes the
 * Harness uses for agent-scoped events.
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

  /** Per-agent counters for the turn in progress. */
  const counters = new Map()

  ctx.effect(() => {
    const disposers = buildTools({ config, paths }).map((definition) =>
      ctx.tools.register(definition),
    )
    return () => {
      for (const dispose of disposers) {
        if (typeof dispose === 'function') dispose()
      }
    }
  })

  ctx.on('tools/result', (exec) => {
    const agent = agentOf(exec) ?? (exec && typeof exec === 'object' ? exec.agent ?? null : null)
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
    if (counter === undefined || counter.toolCalls === 0) return
    counters.delete(agent.id)
    const record = makeTaskRecord({
      sessionId: agent.session?.id ?? agent.id,
      area: areaOf(counter.cwd, config.areas),
      cwd: counter.cwd,
      start: counter.start,
      end: new Date().toISOString(),
      counters: counter,
    })
    appendTask(paths.tasks, record).catch(() => {})
  })
}
