import * as vscode from 'vscode'
import type { Model } from './annotations.ts'
import type { Dependency, Workspace } from './deps.ts'

type Item = Workspace | Dependency | { file: string; line: number; symbols: string }

/** Every direct dependency by workspace; each opens to where it is imported. */
export class DependencyTree implements vscode.TreeDataProvider<Item> {
  private readonly changed = new vscode.EventEmitter<void>()
  readonly onDidChangeTreeData = this.changed.event
  private model: Model | undefined

  show(model: Model | undefined): void {
    this.model = model
    this.changed.fire()
  }

  getChildren(item?: Item): Item[] {
    const model = this.model
    if (!model) return []
    if (!item) return model.workspaces
    if ('dependencies' in item) return item.dependencies
    if (!('packageName' in item)) return []
    const references = model.details.get(item.packageName)?.usage?.references ?? []
    return references
      .filter((r) => r.version === item.version)
      .map((r) => ({ file: r.file, line: r.line, symbols: r.symbols.join(', ') }))
  }

  getTreeItem(item: Item): vscode.TreeItem {
    const { Collapsed, Expanded, None } = vscode.TreeItemCollapsibleState
    if ('dependencies' in item) {
      const node = new vscode.TreeItem(item.name, this.model?.workspaces.length === 1 ? Expanded : Collapsed)
      node.description = String(item.dependencies.length)
      node.iconPath = new vscode.ThemeIcon('folder-library')
      return node
    }
    if (!('packageName' in item)) {
      const node = new vscode.TreeItem(`${item.file}:${item.line}`, None)
      node.description = item.symbols
      node.iconPath = new vscode.ThemeIcon('symbol-reference')
      node.command = {
        command: 'deplens.openLocation',
        title: 'Open',
        arguments: [this.model!.root, { file: item.file, line: item.line, message: '' }],
      }
      return node
    }
    const used = this.model?.details.get(item.packageName)?.usage?.references.some((r) => r.version === item.version)
    const node = new vscode.TreeItem(item.key, used ? Collapsed : None)
    node.description = [item.version, item.kind === 'prod' ? '' : item.kind, ...item.notes].filter(Boolean).join(' · ')
    // A plain string: the text comes from the lockfile and is not Markdown.
    node.tooltip = [`${item.packageName} ${item.version}`, `declared as ${item.specifier || '(no range)'}`, ...item.notes].join('\n')
    node.iconPath = item.warning
      ? new vscode.ThemeIcon('warning', new vscode.ThemeColor('editorWarning.foreground'))
      : new vscode.ThemeIcon('package')
    node.contextValue = 'package'
    return node
  }
}
