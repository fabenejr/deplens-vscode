import { existsSync } from 'node:fs'
import { join } from 'node:path'
import * as vscode from 'vscode'

export const LOCKFILES = ['pnpm-lock.yaml', 'package-lock.json', 'uv.lock', 'Cargo.lock']

export function hasLockfile(folder: vscode.WorkspaceFolder): boolean {
  return LOCKFILES.some((file) => existsSync(join(folder.uri.fsPath, file)))
}

/** Offers `deplens mcp` to the editor, one server per folder with a lockfile. */
export function registerMcp(binary: () => string, log: (line: string) => void): vscode.Disposable {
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
      if (e.affectsConfiguration('deplens.path')) changed.fire()
    }),
    vscode.lm.registerMcpServerDefinitionProvider('deplens.mcp', {
      onDidChangeMcpServerDefinitions: changed.event,
      provideMcpServerDefinitions() {
        const folders = (vscode.workspace.workspaceFolders ?? []).filter(hasLockfile)
        if (folders.length === 0) return []
        let command: string
        try {
          command = binary()
        } catch (error) {
          log(error instanceof Error ? error.message : String(error))
          return []
        }
        return folders.map((folder) => {
          const label = folders.length === 1 ? 'deplens' : `deplens (${folder.name})`
          const server = new vscode.McpStdioServerDefinition(label, command, ['mcp', '-dir', folder.uri.fsPath])
          server.cwd = folder.uri
          return server
        })
      },
    }),
  )
}
