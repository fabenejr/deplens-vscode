import { isAbsolute, relative, resolve, sep } from 'node:path'
import * as vscode from 'vscode'
import { packageDetail } from './client.ts'
import { declarations } from './manifest.ts'
import type { Group, Location, Problem } from './problems.ts'
import type { Session } from './server.ts'
import { whyChains } from './why.ts'

type Item = Group | Problem

export class ProblemTree implements vscode.TreeDataProvider<Item> {
  private readonly changed = new vscode.EventEmitter<void>()
  readonly onDidChangeTreeData = this.changed.event
  private groups: Group[] = []
  private root: vscode.Uri | undefined

  show(root: vscode.Uri | undefined, groups: Group[]): void {
    this.root = root
    this.groups = groups
    this.changed.fire()
  }

  getChildren(item?: Item): Item[] {
    if (!item) return this.groups
    return 'problems' in item ? item.problems : []
  }

  getTreeItem(item: Item): vscode.TreeItem {
    if ('problems' in item) {
      const node = new vscode.TreeItem(item.title, vscode.TreeItemCollapsibleState.Collapsed)
      node.description = String(item.problems.length)
      return node
    }
    const node = new vscode.TreeItem(item.title)
    node.description = item.description
    // A plain string: the text comes from the lockfile and is not Markdown.
    node.tooltip = item.detail
    node.iconPath = new vscode.ThemeIcon(item.severity === 'warning' ? 'warning' : 'info')
    node.contextValue = item.change === false ? 'import' : 'package'
    const location = item.locations[0]
    if (location && this.root) {
      node.command = { command: 'deplens.openLocation', title: 'Open', arguments: [this.root, location] }
    }
    return node
  }
}

/** The file of a location, or undefined when it would leave the repository. */
export function fileUri(root: vscode.Uri, file: string): vscode.Uri | undefined {
  const target = resolve(root.fsPath, file)
  const inside = relative(root.fsPath, target)
  if (inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) return undefined
  return root.with({ path: vscode.Uri.file(target).path })
}

function rangeOf(document: vscode.TextDocument, { line, dependency }: Location): vscode.Range | undefined {
  if (line !== undefined) {
    if (line < 1 || line > document.lineCount) return undefined
    const text = document.lineAt(line - 1)
    return new vscode.Range(line - 1, text.firstNonWhitespaceCharacterIndex, line - 1, text.text.length)
  }
  const found = declarations(document.getText()).find((d) => d.key === dependency || d.name === dependency)
  return found && new vscode.Range(document.positionAt(found.start), document.positionAt(found.end))
}

export async function openLocation(root: vscode.Uri, location: Location): Promise<void> {
  const uri = fileUri(root, location.file)
  if (!uri) return
  const document = await vscode.workspace.openTextDocument(uri)
  const selection = rangeOf(document, location)
  await vscode.window.showTextDocument(document, selection ? { selection } : {})
}

export async function diagnostics(root: vscode.Uri, groups: Group[]): Promise<[vscode.Uri, vscode.Diagnostic[]][]> {
  const byFile = new Map<string, { location: Location; problem: Problem }[]>()
  for (const problem of groups.flatMap((g) => g.problems)) {
    for (const location of problem.locations) {
      byFile.set(location.file, [...(byFile.get(location.file) ?? []), { location, problem }])
    }
  }

  const result: [vscode.Uri, vscode.Diagnostic[]][] = []
  for (const [file, entries] of byFile) {
    const uri = fileUri(root, file)
    if (!uri) continue
    let document: vscode.TextDocument
    try {
      document = await vscode.workspace.openTextDocument(uri)
    } catch {
      continue // Removed since deplens read the repository.
    }
    result.push([
      uri,
      entries.flatMap(({ location, problem }) => {
        const range = rangeOf(document, location)
        if (!range) return []
        const severity =
          problem.severity === 'warning' ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Information
        const diagnostic = new vscode.Diagnostic(range, location.message, severity)
        diagnostic.source = 'deplens'
        return [diagnostic]
      }),
    ])
  }
  return result
}

/** Shows why a dependency of a package.json is installed. */
export function whyHover(session: () => Promise<Session> | undefined): vscode.HoverProvider {
  return {
    async provideHover(document, position) {
      const running = session()
      if (!running) return undefined
      const offset = document.offsetAt(position)
      const found = declarations(document.getText()).find((d) => offset >= d.start && offset < d.end)
      if (!found) return undefined
      try {
        const detail = await packageDetail(await running, found.name)
        const text = new vscode.MarkdownString()
        text.appendMarkdown('**deplens**: why it is installed')
        text.appendCodeblock(whyChains(detail).join('\n') || 'Nothing depends on it.', 'text')
        if (detail.deprecated) text.appendText(`Deprecated: ${detail.deprecated}`)
        const range = new vscode.Range(document.positionAt(found.start), document.positionAt(found.end))
        return new vscode.Hover(text, range)
      } catch {
        return undefined // Not installed, or deplens is stopping.
      }
    },
  }
}
