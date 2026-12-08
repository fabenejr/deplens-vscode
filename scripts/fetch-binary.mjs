// Puts the deplens release binary for one VS Code target in bin/, so that
// `vsce package --target <target>` ships it. The release must be published.
//
//   node scripts/fetch-binary.mjs <linux-x64|linux-arm64|darwin-x64|darwin-arm64|win32-x64>
//
// Needs the GitHub CLI, which downloads the asset and verifies its provenance.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const REPO = 'fabenejr/deplens'
const TARGETS = {
  'linux-x64': 'linux_amd64',
  'linux-arm64': 'linux_arm64',
  'darwin-x64': 'darwin_amd64',
  'darwin-arm64': 'darwin_arm64',
  'win32-x64': 'windows_amd64',
}

const target = process.argv[2]
if (!Object.hasOwn(TARGETS, target)) {
  console.error(`usage: fetch-binary.mjs <${Object.keys(TARGETS).join('|')}>`)
  process.exit(2)
}
const platform = TARGETS[target]
const windows = target.startsWith('win32')
const { version } = JSON.parse(readFileSync('package.json', 'utf8')).deplens
const archive = `deplens_${platform}.${windows ? 'zip' : 'tar.gz'}`
const dir = mkdtempSync(join(tmpdir(), 'deplens-'))
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' })

try {
  run('gh', ['release', 'download', `v${version}`, '--repo', REPO, '--dir', dir, '--pattern', archive, '--pattern', 'checksums.txt'])

  const sha256 = createHash('sha256').update(readFileSync(join(dir, archive))).digest('hex')
  const listed = readFileSync(join(dir, 'checksums.txt'), 'utf8')
    .split('\n')
    .some((line) => line.trim().split(/\s+\*?/).join(' ') === `${sha256} ${archive}`)
  if (!listed) throw new Error(`checksum mismatch for ${archive}`)
  run('gh', ['attestation', 'verify', join(dir, archive), '--repo', REPO])

  // bsdtar (Windows, macOS) reads zip; GNU tar does not.
  if (windows && process.platform === 'linux') run('unzip', ['-q', join(dir, archive), '-d', dir])
  else run(process.platform === 'win32' ? join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar', ['-xf', join(dir, archive), '-C', dir])

  const name = windows ? 'deplens.exe' : 'deplens'
  rmSync('bin', { recursive: true, force: true })
  mkdirSync('bin')
  copyFileSync(join(dir, `deplens_${platform}`, name), join('bin', name))
  chmodSync(join('bin', name), 0o755)
  console.log(`bin/${name}: deplens ${version} (${platform})`)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
