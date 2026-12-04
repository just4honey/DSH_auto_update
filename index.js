/**
 * dsh-selflearn — the self-improvement loop for DeepSeek Harness.
 *
 * Milestone 0 provides the package skeleton and one diagnostic tool. Later
 * milestones add the decision store, the task journal, search, the background
 * review, the inbox and the weekly improvement session. Every registration is
 * owned by the plugin's effect, so unloading the bundle removes it.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { defineTool } from '@deepseek-ai/dsh-tools'

import { loadConfig } from './lib/config.js'
import { resolvePaths } from './lib/paths.js'
import { buildStatus } from './lib/status.js'

export const name = 'selflearn'
export const inject = ['tools']

/** Package version, read once so the status tool never guesses. */
const VERSION = JSON.parse(
  readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf8'),
).version

/**
 * Cordis plugin entry.
 * @param {import('@deepseek-ai/cordis').Context} ctx - owning context.
 * @param {unknown} rawConfig - the patch row config.
 */
export function apply(ctx, rawConfig) {
  const config = loadConfig(rawConfig)
  const paths = resolvePaths(config)

  ctx.effect(() => {
    const dispose = ctx.tools.register(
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
    )
    return () => {
      if (typeof dispose === 'function') dispose()
    }
  })
}
