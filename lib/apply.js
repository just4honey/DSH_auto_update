/**
 * Applying a candidate: the only place where the loop changes behaviour.
 *
 * A rule goes into a marked block inside the target file, so the plugin owns
 * that block and a human owns everything around it. A procedure lands in the
 * staging directory, never straight into the live skill library. Every apply is
 * followed by a git commit, which is what makes the rollback real.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'

import { ensureDir, readFileOrEmpty, serializeFrontmatter, writeFileAtomic } from './fsx.js'

const run = promisify(execFile)

/** Opening marker of the plugin-owned rules block. */
export const BLOCK_START = '<!-- selflearn:rules:start -->'
/** Closing marker of the plugin-owned rules block. */
export const BLOCK_END = '<!-- selflearn:rules:end -->'

/**
 * Insert a rule into the plugin-owned block of a Markdown file.
 * The function is pure: the same input always produces the same output.
 * @param {string} text - current file contents.
 * @param {string} rule - one-line rule text.
 * @returns {{text: string, changed: boolean}} updated contents.
 */
export function upsertRuleBlock(text, rule) {
  const line = `- ${rule.trim()}`
  const source = text ?? ''
  const start = source.indexOf(BLOCK_START)
  const end = source.indexOf(BLOCK_END)

  if (start < 0 || end < start) {
    const head = source.trimEnd()
    const block = [BLOCK_START, line, BLOCK_END].join('\n')
    return { text: `${head === '' ? '' : `${head}\n\n`}${block}\n`, changed: true }
  }

  const before = source.slice(0, start + BLOCK_START.length)
  const inside = source.slice(start + BLOCK_START.length, end)
  const after = source.slice(end)
  if (inside.split('\n').some((row) => row.trim() === line)) return { text: source, changed: false }
  const body = inside.replace(/\s+$/, '')
  return { text: `${before}${body}\n${line}\n${after}`, changed: true }
}

/**
 * Resolve the file a rule belongs to.
 * @param {string} scope - `core` or `area:<name>`.
 * @param {{paths: Record<string, string>, areas: Record<string, string>}} deps - plugin state.
 * @returns {string} absolute file path.
 */
export function ruleFileFor(scope, deps) {
  const value = String(scope ?? 'core')
  if (value === 'core' || value === '') {
    return path.join(path.dirname(deps.paths.root), 'AGENTS.md')
  }
  const match = /^area:(.+)$/.exec(value)
  if (match === null) throw new Error(`unknown scope: ${value}`)
  const area = match[1]
  const target = deps.areas?.[area]
  if (typeof target !== 'string' || target === '') throw new Error(`unknown area: ${area}`)
  const expanded = target.startsWith('~/')
    ? path.join(process.env.HOME ?? '', target.slice(2))
    : target
  return path.join(expanded, 'AGENTS.local.md')
}

/**
 * Transliterate a title into a skill-name slug.
 * @param {string} title - candidate title.
 * @returns {string} lower-case, hyphenated latin slug.
 */
export function slugify(title) {
  const map = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i',
    й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't',
    у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '',
    э: 'e', ю: 'yu', я: 'ya',
  }
  const latin = [...String(title ?? '').toLowerCase()]
    .map((char) => map[char] ?? char)
    .join('')
  const slug = latin
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return slug === '' ? 'selflearn-procedure' : slug
}

/**
 * Build the staged SKILL.md for a procedure candidate.
 * @param {{id: string, title: string, body: string}} candidate - candidate.
 * @returns {string} the skill document.
 */
export function buildSkillDocument(candidate) {
  const name = slugify(candidate.title)
  return serializeFrontmatter(
    { name, description: candidate.title },
    [candidate.body?.trim() ?? '', '', `Источник: ${candidate.id}`].join('\n'),
  )
}

/**
 * Run a git command, returning a structured result instead of throwing.
 * @param {string} dir - repository directory.
 * @param {string[]} args - arguments after `-C <dir>`.
 * @returns {Promise<{ok: boolean, stdout?: string, reason?: string}>} outcome.
 */
export async function git(dir, args) {
  try {
    const { stdout } = await run('git', ['-C', dir, ...args], { timeout: 20000 })
    return { ok: true, stdout }
  } catch (error) {
    return { ok: false, reason: String(error?.stderr ?? error?.message ?? error).trim() }
  }
}

/**
 * Whether a directory is inside a git work tree.
 * @param {string} dir - directory to test.
 * @returns {Promise<boolean>} true when git can describe it.
 */
export async function isGitRepo(dir) {
  const result = await git(dir, ['rev-parse', '--is-inside-work-tree'])
  return result.ok
}

/**
 * Commit the target file of an apply.
 * @param {string} dir - repository root (the file's directory must be inside it).
 * @param {string} message - commit message.
 * @returns {Promise<{ok: boolean, reason?: string}>} outcome.
 */
export async function commitChange(dir, message) {
  if (!(await isGitRepo(dir))) return { ok: false, reason: 'not-a-git-repository' }
  const added = await git(dir, ['add', '-A'])
  if (!added.ok) return { ok: false, reason: added.reason }
  const committed = await git(dir, ['commit', '-m', message])
  if (!committed.ok) return { ok: false, reason: committed.reason }
  return { ok: true }
}

/**
 * Apply one candidate.
 * @param {object} input - apply inputs.
 * @param {object} input.candidate - candidate record with `id`, `kind`, `scope`, `title`, `body`.
 * @param {{paths: Record<string, string>, areas: Record<string, string>}} input.deps - plugin state.
 * @param {boolean} [input.dryRun] - compute the change without writing.
 * @returns {Promise<{ok: boolean, kind: string, file?: string, preview?: string,
 *   changed?: boolean, committed?: boolean, reason?: string}>} outcome.
 */
export async function applyCandidate(input) {
  const { candidate, deps } = input
  const dryRun = input.dryRun === true
  const kind = candidate.kind

  if (kind === 'rule' || kind === 'simplification') {
    const file = ruleFileFor(candidate.scope, deps)
    const current = await readFileOrEmpty(file)
    const ruleText = String(candidate.title ?? '').trim()
    const { text, changed } = upsertRuleBlock(current, ruleText)
    if (dryRun) return { ok: true, kind, file, changed, preview: text }
    if (changed) {
      await ensureDir(path.dirname(file))
      await writeFileAtomic(file, text)
    }
    const committed = changed ? await commitChange(path.dirname(file), `selflearn: ${candidate.id} ${ruleText}`) : { ok: true }
    return { ok: true, kind, file, changed, committed: committed.ok, reason: committed.reason }
  }

  if (kind === 'procedure') {
    const dir = path.join(deps.paths.staging, String(candidate.id))
    const file = path.join(dir, 'SKILL.md')
    const document = buildSkillDocument(candidate)
    if (dryRun) return { ok: true, kind, file, changed: true, preview: document }
    await ensureDir(dir)
    await writeFileAtomic(file, document)
    return { ok: true, kind, file, changed: true, committed: false, reason: 'staged-only' }
  }

  throw new Error(`cannot apply candidate kind: ${kind ?? 'unknown'}`)
}


