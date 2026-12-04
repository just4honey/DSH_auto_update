/**
 * Area resolution and small path helpers.
 *
 * An area is a working space declared in the plugin config as a name-to-path
 * map. The longest matching prefix wins, so a nested area beats its parent.
 */
import os from 'node:os'
import path from 'node:path'

/**
 * Expand a leading `~` to the home directory.
 * @param {string} value - configured path.
 * @returns {string} absolute path.
 */
export function expandHome(value) {
  if (value === '~') return os.homedir()
  if (value.startsWith('~/')) return path.join(os.homedir(), value.slice(2))
  return value
}

/**
 * Resolve the area for a working directory.
 * @param {string|undefined} cwd - the session working directory.
 * @param {Record<string, string>} areas - configured area paths.
 * @returns {string} the area name, or `unknown`.
 */
export function areaOf(cwd, areas) {
  if (typeof cwd !== 'string' || cwd === '') return 'unknown'
  let best = null
  for (const [name, configured] of Object.entries(areas ?? {})) {
    const prefix = expandHome(String(configured)).replace(/\/+$/, '')
    if (cwd === prefix || cwd.startsWith(`${prefix}/`)) {
      if (best === null || prefix.length > best.length) best = { name, length: prefix.length }
    }
  }
  return best?.name ?? 'unknown'
}
