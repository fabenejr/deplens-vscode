// The vulnerability source of the settings, turned into the flags of deplens.
// Without the editor API so it can be tested.
import { execFile } from 'node:child_process'

/** -vuln-source, left out for the default so a deplens older than the flag still starts. */
export function vulnSourceFlags(source: string): string[] {
  return source === 'snyk' || source === 'off' ? ['-vuln-source', source] : []
}

/** What `deplens mcp -h` prints; empty when it cannot be run. */
export function mcpHelp(command: string): Promise<string> {
  return new Promise((resolve) => {
    execFile(command, ['mcp', '-h'], { timeout: 10_000, windowsHide: true }, (_error, stdout, stderr) => resolve(stdout + stderr))
  })
}

/**
 * The flags `deplens mcp` can be started with. The editor starts it, so a
 * refused flag cannot be retried: an older deplens is asked for its help first.
 */
export async function mcpFlags(flags: string[], help: () => Promise<string>): Promise<string[]> {
  const [name] = flags
  if (!name) return []
  const text = await help().catch(() => '')
  return text.includes(name) ? flags : []
}
