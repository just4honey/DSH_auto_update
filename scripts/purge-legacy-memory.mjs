#!/usr/bin/env node
/**
 * Remove the legacy memory directory after archiving it.
 *
 * The previous memory plugin is gone, but its files still sit in `$DSH_HOME/memory`.
 * This script archives the directory into `$DSH_HOME/backup/` and only then
 * removes it. It refuses to run without `--confirm`.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const home = process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh')
const legacy = path.join(home, 'memory')
const backupDir = path.join(home, 'backup')
const stamp = new Date().toISOString().slice(0, 10)
const archive = path.join(backupDir, `memory-${stamp}.tar.gz`)

if (!process.argv.includes('--confirm')) {
  console.error('refusing to delete: pass --confirm to archive and remove', legacy)
  process.exit(2)
}

if (!existsSync(legacy)) {
  console.log('nothing to do: legacy memory directory is absent')
  process.exit(0)
}

mkdirSync(backupDir, { recursive: true })
execFileSync('tar', ['-czf', archive, '-C', home, 'memory'], { stdio: 'inherit' })
console.log('archived to', archive)

execFileSync('rm', ['-rf', legacy], { stdio: 'inherit' })
console.log('removed', legacy)
