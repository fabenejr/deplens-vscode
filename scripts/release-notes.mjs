// Prints the CHANGELOG.md section of one version, for the GitHub Release.
//
//   node scripts/release-notes.mjs <version>
//
// Accepts headings such as `## 0.2.0`, `## [0.2.0]` and `## v0.2.0 - 2026-12-10`.
// Exits 1 when the section is missing or empty.
import { readFileSync } from 'node:fs'

const version = process.argv[2]?.replace(/^v/, '')
if (!version) {
  console.error('usage: release-notes.mjs <version>')
  process.exit(2)
}

const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const heading = new RegExp(`^##\\s+\\[?v?${escaped}\\]?(\\s|$)`)
const lines = readFileSync('CHANGELOG.md', 'utf8').split(/\r?\n/)
const start = lines.findIndex((line) => heading.test(line))
if (start === -1) {
  console.error(`CHANGELOG.md has no "## ${version}" section`)
  process.exit(1)
}
const end = lines.findIndex((line, i) => i > start && /^##\s/.test(line))
const notes = lines
  .slice(start + 1, end === -1 ? undefined : end)
  // Link definitions such as `[0.2.0]: https://...` close the file.
  .filter((line) => !/^\[[^\]]+\]:\s/.test(line))
  .join('\n')
  .trim()
if (!notes) {
  console.error(`the "## ${version}" section of CHANGELOG.md is empty`)
  process.exit(1)
}
console.log(notes)
