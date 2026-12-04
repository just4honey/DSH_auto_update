import test from 'node:test'
import assert from 'node:assert/strict'

/**
 * The plugin entry imports `@deepseek-ai/dsh-tools`, which resolves only inside
 * a Harness installation. The test therefore skips in a plain checkout and runs
 * a smoke check when the package is resolvable.
 */
test('plugin entry loads and registers one tool', async (t) => {
  let mod
  try {
    mod = await import('../index.js')
  } catch (error) {
    t.skip(`@deepseek-ai/dsh-tools is not resolvable here: ${error.code ?? error.message}`)
    return
  }

  assert.equal(mod.name, 'selflearn')
  assert.deepEqual(mod.inject, ['tools'])

  const registered = []
  let effectDisposer = null
  const ctx = {
    tools: { register: (definition) => { registered.push(definition); return () => {} } },
    effect: (fn) => { effectDisposer = fn() },
    logger: { info() {} },
  }

  mod.apply(ctx, {})
  assert.equal(registered.length, 1)
  assert.equal(registered[0].name ?? registered[0].definition?.name, 'selflearn_status')
  assert.equal(typeof effectDisposer, 'function')
})
