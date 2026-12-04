/**
 * Filesystem layout for the plugin's own data.
 *
 * Everything lives under `$DSH_HOME/<dataDir>` so the plugin never writes into
 * the memory directory owned by another plugin and never outside the Harness
 * home.
 */
import os from 'node:os'
import path from 'node:path'

/**
 * Resolve the Harness home directory.
 * @param {NodeJS.ProcessEnv} [env] - environment to read.
 * @returns {string} absolute path to `$DSH_HOME`.
 */
export function dshHome(env = process.env) {
  const fromEnv = env.DSH_HOME
  if (typeof fromEnv === 'string' && fromEnv.trim() !== '') return fromEnv.trim()
  return path.join(os.homedir(), '.dsh')
}

/**
 * Build every path the plugin uses.
 * @param {{dataDir: string}} config - normalized configuration.
 * @param {NodeJS.ProcessEnv} [env] - environment to read.
 * @returns {Record<string, string>} absolute paths.
 */
export function resolvePaths(config, env = process.env) {
  const root = path.join(dshHome(env), config.dataDir)
  return {
    root,
    decisions: path.join(root, 'decisions'),
    inbox: path.join(root, 'inbox'),
    journal: path.join(root, 'journal'),
    tasks: path.join(root, 'journal', 'tasks.jsonl'),
    usage: path.join(root, 'journal', 'usage.jsonl'),
    index: path.join(root, 'index.db'),
    state: path.join(root, 'state.json'),
    models: path.join(root, 'models'),
    staging: path.join(root, 'staging'),
  }
}
