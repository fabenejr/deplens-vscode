import { accessSync, constants, statSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'

export interface BinaryOptions {
  /** The user's `deplens.path` setting. */
  configured: string
  extensionDir: string
  path: string | undefined
  platform: NodeJS.Platform
}

/**
 * Returns the absolute path of the deplens executable: the configured one, the
 * one shipped in the VSIX, or the first on PATH.
 *
 * It never returns a bare name: spawning one on Windows would look in the
 * working directory first, which is the repository being analyzed.
 */
export function findBinary({ configured, extensionDir, path, platform }: BinaryOptions): string {
  const name = platform === 'win32' ? 'deplens.exe' : 'deplens'

  if (configured) {
    if (!isAbsolute(configured)) throw new Error('deplens.path must be an absolute path.')
    if (!isExecutable(configured)) throw new Error(`deplens.path is not an executable file: ${configured}`)
    return configured
  }

  const bundled = join(extensionDir, 'bin', name)
  if (isExecutable(bundled)) return bundled

  for (const dir of (path ?? '').split(delimiter)) {
    // Relative entries such as "." would resolve inside the repository.
    if (!isAbsolute(dir)) continue
    const candidate = join(dir, name)
    if (isExecutable(candidate)) return candidate
  }

  throw new Error('deplens was not found. Install it or set deplens.path.')
}

function isExecutable(file: string): boolean {
  try {
    if (!statSync(file).isFile()) return false
    accessSync(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}
