#!/usr/bin/env node
/**
 * Initialise the core as a git repository.
 *
 * The core is `$DSH_HOME` itself: AGENTS.md, skills, decisions and the inbox
 * live there, everything else is runtime and ignored. The script is idempotent:
 * it writes the ignore file, initialises git when missing, and commits the
 * tracked state.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const home = process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh')

const IGNORE = `# Secrets — never commit
.credentials.yaml
*.token
.anonymous-user-id

# Runtime state — recreated by the harness
sessions/
storages/
state/
cache/
attachments/
llm-deepseek/
dsh-market/
dsh-runtimes/
tools/
plugins/
profiles/
memory/
backup/

# Self-learn runtime — derived or machine-local
selflearn/index.db
selflearn/state.json
selflearn/models/
selflearn/journal/
selflearn/staging/

# Noise
.DS_Store
*.log
`

const AGENTS_HEADER = `# Правила ядра

Этот файл читается в каждой сессии. Держи его коротким: подробности живут в
\`modules/\`, а правила, записанные плагином selflearn, — в блоке ниже.

<!-- selflearn:rules:start -->
<!-- selflearn:rules:end -->
`

function run(args) {
  return execFileSync('git', ['-C', home, ...args], { encoding: 'utf8', stdio: 'pipe' })
}

function main() {
  mkdirSync(home, { recursive: true })
  writeFileSync(path.join(home, '.gitignore'), IGNORE, 'utf8')

  const agents = path.join(home, 'AGENTS.md')
  if (!existsSync(agents)) {
    writeFileSync(agents, AGENTS_HEADER, 'utf8')
    console.log('created AGENTS.md')
  } else {
    const text = readFileSync(agents, 'utf8')
    if (!text.includes('<!-- selflearn:rules:start -->')) {
      writeFileSync(agents, `${text.trimEnd()}\n\n<!-- selflearn:rules:start -->\n<!-- selflearn:rules:end -->\n`, 'utf8')
      console.log('added the selflearn rules block to AGENTS.md')
    }
  }

  let inGit = false
  try {
    run(['rev-parse', '--is-inside-work-tree'])
    inGit = true
  } catch {
    inGit = false
  }
  if (!inGit) {
    run(['init'])
    console.log('initialised a git repository in', home)
  }

  run(['add', '-A'])
  try {
    run(['commit', '-m', 'core: initial state'])
    console.log('committed the core state')
  } catch (error) {
    console.log('nothing to commit or commit failed:', String(error.stderr ?? error.message).trim())
  }

  console.log(`core: ${home}`)
}

main()
