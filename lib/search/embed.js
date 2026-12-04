/**
 * The local embedding adapter.
 *
 * The model runs on this machine through `@huggingface/transformers`; nothing
 * leaves the computer and there is no per-query cost. The adapter loads lazily
 * on the first query and degrades to keyword-only search when the package or
 * the model is unavailable, so a missing download never breaks the plugin.
 */
import path from 'node:path'

/**
 * Build an embedder bound to one model and cache directory.
 * @param {{model: string, cacheDir: string, dtype?: string}} options - embedder options.
 * @returns {{embed: (texts: string[]) => Promise<Float32Array[]|null>, error: () => string|null,
 *   model: string}} the embedder.
 */
export function createEmbedder(options) {
  const model = options.model
  const cacheDir = options.cacheDir
  const dtype = options.dtype ?? 'q8'
  let pipelinePromise = null
  let failure = null

  async function load() {
    if (pipelinePromise !== null) return pipelinePromise
    pipelinePromise = (async () => {
      const { pipeline, env } = await import('@huggingface/transformers')
      env.cacheDir = cacheDir
      env.allowLocalModels = false
      return pipeline('feature-extraction', model, { dtype })
    })()
    return pipelinePromise
  }

  return {
    model,
    error: () => failure,
    /**
     * Embed a batch of texts.
     * @param {string[]} texts - inputs.
     * @returns {Promise<Float32Array[]|null>} vectors, or null when unavailable.
     */
    async embed(texts) {
      if (failure !== null) return null
      if (!Array.isArray(texts) || texts.length === 0) return []
      try {
        const extractor = await load()
        const output = await extractor(texts, { pooling: 'mean', normalize: true })
        const [count, dim] = output.dims
        const vectors = []
        for (let index = 0; index < count; index += 1) {
          vectors.push(Float32Array.from(output.data.slice(index * dim, (index + 1) * dim)))
        }
        return vectors
      } catch (error) {
        failure = String(error?.message ?? error)
        return null
      }
    },
  }
}

/**
 * Default model cache directory.
 * @param {string} modelsDir - plugin models directory.
 * @returns {string} cache path.
 */
export function defaultCacheDir(modelsDir) {
  return path.join(modelsDir, 'transformers')
}

/**
 * Cosine similarity of two normalized vectors.
 * @param {Float32Array} left - first vector.
 * @param {Float32Array} right - second vector.
 * @returns {number} similarity in `[-1, 1]`.
 */
export function cosine(left, right) {
  const length = Math.min(left.length, right.length)
  let sum = 0
  for (let index = 0; index < length; index += 1) sum += left[index] * right[index]
  return sum
}
