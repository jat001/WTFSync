import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { getReleaseNotes } from '../src/lib/changelog.ts'

const [, , tag, output] = process.argv
if (!tag || !output) throw new Error('Usage: node scripts/extract-release-notes.mjs <tag> <output>')

const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8')
const notes = getReleaseNotes(changelog, tag)
if (notes.length === 0 || notes.length > 1500) {
  throw new Error(`The ${tag} section in CHANGELOG.md must contain between 1 and 1500 characters.`)
}

mkdirSync(dirname(output), { recursive: true })
writeFileSync(output, `${notes}\n`, 'utf8')
