/**
 * dsh-selflearn — the self-improvement loop for DeepSeek Harness.
 *
 * The package keeps one Cordis plugin and grows it milestone by milestone:
 * M0 added the diagnostic tool, M1 adds the decision store. Every registration
 * is owned by the plugin's effect, so unloading the bundle removes it.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { defineTool } from '@deepseek-ai/dsh-tools'

import { loadConfig } from './lib/config.js'
import { resolvePaths } from './lib/paths.js'
import { buildStatus } from './lib/status.js'
import { writeDecision } from './lib/decisions.js'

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
  ]
}

/**
 * Cordis plugin entry.
 * @param {import('@deepseek-ai/cordis').Context} ctx - owning context.
 * @param {unknown} rawConfig - the patch row config.
 */
export function apply(ctx, rawConfig) {
  const config = loadConfig(rawConfig)
  const paths = resolvePaths(config)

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
}
