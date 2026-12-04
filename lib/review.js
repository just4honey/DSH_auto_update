/**
 * The background review.
 *
 * A finished episode is handed to a separate, tool-less child agent with one
 * question: what should change in the rules or the procedures? The child never
 * touches files; its answer is parsed into candidates and written to the inbox,
 * where a human decides.
 *
 * Parsing and episode assembly are pure so the whole contract is testable
 * without a live model.
 */

/** Phrases that mark a human correction rather than a new task. */
const CORRECTION_MARKERS = [
  /не так/i,
  /не то\b/i,
  /переделай/i,
  /исправь/i,
  /не понял/i,
  /непонятно/i,
  /заново/i,
  /верни как было/i,
  /это не работает/i,
]

/**
 * Decide whether a human message reads like a correction.
 * @param {string} text - user message text.
 * @returns {boolean} true for correction-like text.
 */
export function looksLikeCorrection(text) {
  const value = String(text ?? '')
  return CORRECTION_MARKERS.some((marker) => marker.test(value))
}

/**
 * Extract the plain text of one conversation message.
 * @param {unknown} message - derived message.
 * @returns {string} text parts joined.
 */
export function contentText(message) {
  const content = message?.content
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((block) => (block && typeof block === 'object' && typeof block.text === 'string' ? block.text : ''))
    .filter((text) => text !== '')
    .join('\n')
}

/** Russian role labels used in the transcript. */
const ROLE_LABELS = { user: 'человек', assistant: 'агент', system: 'система', tool: 'инструмент' }

/**
 * Render the tail of a conversation as a compact transcript.
 * @param {unknown[]} messages - derived messages.
 * @param {{maxMessages?: number, maxChars?: number, perMessageChars?: number}} [options] - limits.
 * @returns {string} the episode.
 */
export function buildEpisode(messages, options = {}) {
  const maxMessages = options.maxMessages ?? 40
  const maxChars = options.maxChars ?? 12000
  const perMessage = options.perMessageChars ?? 2000
  const lines = []
  let total = 0
  for (const message of (Array.isArray(messages) ? messages : []).slice(-maxMessages)) {
    const text = contentText(message).trim()
    if (text === '') continue
    const clipped = text.length > perMessage ? `${text.slice(0, perMessage)}…` : text
    const line = `${ROLE_LABELS[message?.role] ?? message?.role ?? 'unknown'}: ${clipped}`
    if (total + line.length > maxChars) break
    lines.push(line)
    total += line.length
  }
  return lines.join('\n\n')
}

/**
 * Build the reviewer prompt.
 * @param {string} episode - transcript.
 * @param {{decisions?: string[], area?: string}} [context] - what is already decided.
 * @returns {string} the prompt.
 */
export function buildReviewPrompt(episode, context = {}) {
  const decisions = (context.decisions ?? []).slice(0, 20)
  return [
    'Ты — ревьюер завершённого эпизода работы агента с человеком.',
    'Найди только то, что стоит изменить в правилах поведения, процедурах или решениях.',
    'Не пересказывай эпизод, не хвали, не предлагай общие советы вроде «будь внимательнее».',
    'Если менять нечего — верни nothing: true.',
    '',
    `Область: ${context.area ?? 'unknown'}.`,
    decisions.length > 0 ? `Уже записанные решения (не предлагай повторно):\n- ${decisions.join('\n- ')}` : 'Решений пока нет.',
    '',
    'Эпизод:',
    episode,
    '',
    'Ответ строго одним JSON-объектом, без пояснений и без Markdown:',
    '{"nothing": false, "candidates":[{"kind":"rule|procedure|decision|simplification","scope":"area:<имя>|core","title":"коротко","rationale":"почему, со ссылкой на место в эпизоде","diff":"предлагаемая правка unified diff или пустая строка","confidence":"low|medium|high"}]}',
    '',
    'Правила ответа: не больше трёх кандидатов; каждый — про повторяющуюся проблему или явный провал;',
    'если проблема разовая, верни nothing: true.',
  ].join('\n')
}

/**
 * Parse the reviewer answer into raw candidates.
 * @param {string} text - model output.
 * @returns {{nothing: boolean, candidates: object[]}} parsed answer.
 */
export function parseReviewOutput(text) {
  const source = String(text ?? '')
  const start = source.indexOf('{')
  const end = source.lastIndexOf('}')
  if (start < 0 || end <= start) return { nothing: true, candidates: [] }
  let parsed
  try {
    parsed = JSON.parse(source.slice(start, end + 1))
  } catch {
    return { nothing: true, candidates: [] }
  }
  if (parsed?.nothing === true) return { nothing: true, candidates: [] }
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.candidates) ? parsed.candidates : []
  return { nothing: list.length === 0, candidates: list }
}

/**
 * Extract text from a subagent result, tolerating the shapes the service uses.
 * @param {unknown} result - activation result.
 * @returns {string} the text.
 */
export function textOfResult(result) {
  if (typeof result === 'string') return result
  if (!result || typeof result !== 'object') return ''
  if (typeof result.output === 'string') return result.output
  if (typeof result.text === 'string') return result.text
  const content = result.message?.content ?? result.content
  if (Array.isArray(content)) return contentText({ content })
  return ''
}

/**
 * Run one review over the agent's current episode.
 * @param {object} input - review inputs.
 * @param {object} input.agent - the agent whose episode is reviewed.
 * @param {object} input.config - plugin configuration.
 * @param {string} input.area - resolved area name.
 * @param {string[]} [input.decisions] - recent decision titles.
 * @param {Function} input.startActivation - subagent starter.
 * @param {(raw: object) => Promise<object>} input.writeCandidate - candidate writer.
 * @param {Date} [input.now] - clock, injected for tests.
 * @returns {Promise<{ok: boolean, reason?: string, nothing?: boolean, written?: object[],
 *   duplicates?: string[], invalid?: number}>} the outcome.
 */
export async function runReview(input) {
  const messages = input.agent?.session?.deriveMessages?.() ?? []
  const episode = buildEpisode(messages, { maxChars: input.config.review.maxEpisodeChars })
  if (episode === '') return { ok: false, reason: 'empty-episode' }

  const prompt = buildReviewPrompt(episode, { decisions: input.decisions, area: input.area })
  const name = `review-${(input.now ?? new Date()).getTime().toString(36)}`
  let activation
  try {
    activation = await input.startActivation({
      provider: 'spawn',
      label: 'selflearn review',
      name,
      prompt: [{ type: 'text', text: prompt }],
      parent: input.agent,
      agentPreset: 'minimal',
      delivery: 'caller',
    })
  } catch (error) {
    return { ok: false, reason: `subagent-unavailable: ${error?.message ?? error}` }
  }

  try {
    const result = await activation.result
    const parsed = parseReviewOutput(textOfResult(result))
    if (parsed.nothing) return { ok: true, nothing: true, written: [], duplicates: [], invalid: 0 }

    const written = []
    const duplicates = []
    let invalid = 0
    for (const raw of parsed.candidates.slice(0, 3)) {
      try {
        const outcome = await input.writeCandidate(raw)
        if (outcome.record !== null) written.push(outcome.record)
        else duplicates.push(outcome.duplicateOf)
      } catch {
        invalid += 1
      }
    }
    return { ok: true, nothing: written.length === 0, written, duplicates, invalid }
  } finally {
    try {
      await activation.dispose?.()
    } catch {}
  }
}
