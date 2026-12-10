import { existsSync } from 'node:fs'
import { join } from 'node:path'
import * as vscode from 'vscode'
import { mcpFlags, mcpHelp } from './vulnsource.ts'

export const LOCKFILES = ['pnpm-lock.yaml', 'package-lock.json', 'uv.lock', 'Cargo.lock']

export function hasLockfile(folder: vscode.WorkspaceFolder): boolean {
  return LOCKFILES.some((file) => existsSync(join(folder.uri.fsPath, file)))
}

/** Offers `deplens mcp` to the editor, one server per folder with a lockfile. */
export function registerMcp(
  binary: () => string,
  vulnFlags: () => string[],
  log: (line: string) => void,
): vscode.Disposable {
  // Compatible editors may not have the API.
  if (!vscode.lm?.registerMcpServerDefinitionProvider) return { dispose() {} }

  const changed = new vscode.EventEmitter<void>()
  const lockfiles = vscode.workspace.createFileSystemWatcher(`**/{${LOCKFILES.join(',')}}`, false, true, false)
  return vscode.Disposable.from(
    changed,
    lockfiles,
    lockfiles.onDidCreate(() => changed.fire()),
    lockfiles.onDidDelete(() => changed.fire()),
    vscode.workspace.onDidChangeWorkspaceFolders(() => changed.fire()),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('deplens.path') || e.affectsConfiguration('deplens.vulnerabilities.source')) changed.fire()
    }),
    vscode.lm.registerMcpServerDefinitionProvider('deplens.mcp', {
      onDidChangeMcpServerDefinitions: changed.event,
      async provideMcpServerDefinitions() {
        const folders = (vscode.workspace.workspaceFolders ?? []).filter(hasLockfile)
        if (folders.length === 0) return []
        let command: string
        try {
          command = binary()
        } catch (error) {
          log(error instanceof Error ? error.message : String(error))
          return []
        }
        const wanted = vulnFlags()
        const flags = await mcpFlags(wanted, () => mcpHelp(command))
        if (flags.length < wanted.length) log(`This deplens does not know ${wanted[0]}; its MCP server starts without it.`)
        return folders.map((folder) => {
          const label = folders.length === 1 ? 'deplens' : `deplens (${folder.name})`
          const server = new vscode.McpStdioServerDefinition(label, command, ['mcp', ...flags, '-dir', folder.uri.fsPath])
          server.cwd = folder.uri
          return server
        })
      },
    }),
  )
}
