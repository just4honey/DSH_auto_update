/**
 * Small filesystem helpers shared by every store.
 *
 * The plugin writes files frequently and must never leave a half-written
 * record behind: every write goes to a temporary sibling and is renamed into
 * place, and the parent directory is created on demand.
 */
import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import path from 'node:path'

/**
 * Create a directory when it does not exist yet.
 * @param {string} dir - absolute directory path.
 */
export async function ensureDir(dir) {
  await mkdir(dir, { recursive: true })
}

/**
 * Write a file atomically.
 * @param {string} file - absolute file path.
 * @param {string} data - file contents.
 */
export async function writeFileAtomic(file, data) {
  await ensureDir(path.dirname(file))
  const temp = `${file}.tmp-${randomBytes(4).toString('hex')}`
  await writeFile(temp, data, 'utf8')
  await rename(temp, file)
}

/**
 * Append one JSON record as a line.
 * @param {string} file - absolute file path.
 * @param {unknown} record - JSON-serializable record.
 */
export async function appendJsonl(file, record) {
  await ensureDir(path.dirname(file))
  await appendFile(file, `${JSON.stringify(record)}\n`, 'utf8')
}

/**
 * Read a JSONL file, skipping malformed lines.
 * @param {string} file - absolute file path.
 * @returns {Promise<unknown[]>} parsed records.
 */
export async function readJsonl(file) {
  let text
  try {
    text = await readFile(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
  const records = []
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    try {
      records.push(JSON.parse(trimmed))
    } catch {
      // A truncated tail line is possible after a crash; skip it.
    }
  }
  return records
}

const FRONTMATTER = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/

/**
 * Parse a Markdown file with a `---` frontmatter block.
 * Values are plain strings, JSON arrays/objects, or quoted strings.
 * @param {string} text - file contents.
 * @returns {{data: Record<string, unknown>, body: string}} parsed parts.
 */
export function parseFrontmatter(text) {
  const match = FRONTMATTER.exec(text ?? '')
  if (!match) return { data: {}, body: text ?? '' }
  const data = {}
  for (const line of match[1].split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const separator = trimmed.indexOf(':')
    if (separator < 0) continue
    const key = trimmed.slice(0, separator).trim()
    data[key] = parseValue(trimmed.slice(separator + 1).trim())
  }
  return { data, body: match[2] }
}

/**
 * Parse one frontmatter value.
 * @param {string} raw - raw text after the colon.
 * @returns {unknown} parsed value.
 */
function parseValue(raw) {
  if (raw === '') return ''
  if (raw.startsWith('[') || raw.startsWith('{') || raw.startsWith('"')) {
    try {
      return JSON.parse(raw)
    } catch {
      return raw
    }
  }
  return raw
}

/**
 * Serialize data and a body into a frontmatter document.
 * @param {Record<string, unknown>} data - frontmatter fields.
 * @param {string} body - Markdown body.
 * @returns {string} the document.
 */
export function serializeFrontmatter(data, body) {
  const lines = ['---']
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null) continue
    lines.push(`${key}: ${formatValue(value)}`)
  }
  lines.push('---', '', body ?? '')
  return lines.join('\n')
}

/**
 * Format one value for a frontmatter line.
 * @param {unknown} value - value to format.
 * @returns {string} inline representation.
 */
function formatValue(value) {
  if (Array.isArray(value) || (typeof value === 'object' && value !== null)) {
    return JSON.stringify(value)
  }
  if (typeof value !== 'string') return String(value)
  if (value === '' || value !== value.trim() || /[:#"\n]/.test(value)) return JSON.stringify(value)
  return value
}

/**
 * Read a text file, returning an empty string when it does not exist.
 * @param {string} file - absolute file path.
 * @returns {Promise<string>} file contents or an empty string.
 */
export async function readFileOrEmpty(file) {
  try {
    return await readFile(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return ''
    throw error
  }
}

/**
 * Read and parse one frontmatter document.
 * @param {string} file - absolute file path.
 * @returns {Promise<{data: Record<string, unknown>, body: string}>} parsed parts.
 */
export async function readDocument(file) {
  return parseFrontmatter(await readFile(file, 'utf8'))
}
