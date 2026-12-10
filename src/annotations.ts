import { isAbsolute, relative, sep } from 'node:path'
import * as vscode from 'vscode'
import type { PackageDetail, VulnerableItem } from './api-types.ts'
import { packageDetail } from './client.ts'
import { annotation, importedPackage, type Dependency, type Workspace } from './deps.ts'
import { declarations, sections } from './manifest.ts'
import type { Session } from './server.ts'
import { whyChains } from './why.ts'

/** What the last refresh read. */
export interface Model {
  root: vscode.Uri
  session: Session
  /** Whether deplens read a Node project. */
  node: boolean
  workspaces: Workspace[]
  /** The direct dependencies, by package name. */
  details: Map<string, PackageDetail>
  /** Installed versions with known vulnerabilities. */
  vulnerable: VulnerableItem[]
}

const SOURCES = ['javascript', 'javascriptreact', 'typescript', 'typescriptreact', 'vue', 'svelte']

/**
 * Shows the dependencies where the code is: the installed version at the end
 * of each line of a package.json, a summary above its sections, the package
 * imported by the current line, and hovers on both.
 */
export class Annotations implements vscode.CodeLensProvider, vscode.HoverProvider {
  private model: Model | undefined
  private readonly lensesChanged = new vscode.EventEmitter<void>()
  readonly onDidChangeCodeLenses = this.lensesChanged.event
  private manifestStyle: vscode.TextEditorDecorationType | undefined
  private lineStyle: vscode.TextEditorDecorationType | undefined

  register(): vscode.Disposable {
    const style = () =>
      vscode.window.createTextEditorDecorationType({ after: { margin: '0 0 0 3em' }, rangeBehavior: 1 })
    this.manifestStyle = style()
    this.lineStyle = style()
    const manifests = { scheme: 'file', pattern: '**/package.json' }
    return vscode.Disposable.from(
      this.manifestStyle,
      this.lineStyle,
      this.lensesChanged,
      vscode.languages.registerCodeLensProvider(manifests, this),
      vscode.languages.registerHoverProvider([manifests, ...SOURCES.map((language) => ({ scheme: 'file', language }))], this),
      vscode.window.onDidChangeVisibleTextEditors(() => this.paint()),
      vscode.window.onDidChangeTextEditorSelection((e) => this.paintLine(e.textEditor)),
      vscode.workspace.onDidChangeTextDocument(() => this.paint()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (!e.affectsConfiguration('deplens')) return
        this.lensesChanged.fire()
        this.paint()
      }),
    )
  }

  show(model: Model | undefined): void {
    this.model = model
    this.lensesChanged.fire()
    this.paint()
  }

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    const workspace = this.workspaceOf(document)
    if (!workspace || !enabled('codeLens')) return []
    const lens = (offset: number, title: string, command: string) => {
      const { line } = document.positionAt(offset)
      return new vscode.CodeLens(new vscode.Range(line, 0, line, 0), { title, command })
    }
    const text = document.getText()
    return [
      lens(0, '$(git-compare) Plan a change', 'deplens.planChange'),
      lens(0, '$(link-external) Dashboard', 'deplens.openDashboard'),
      ...sections(text).map(({ start, keys }) => {
        const flagged = workspace.dependencies.filter((d) => d.warning && keys.includes(d.key)).length
        const count = `${keys.length} ${keys.length === 1 ? 'dependency' : 'dependencies'}`
        const title = flagged > 0 ? `$(warning) ${count}, ${flagged} with warnings` : `$(package) ${count}`
        return lens(start, title, 'deplens.dependencies.focus')
      }),
    ]
  }

  async provideHover(document: vscode.TextDocument, position: vscode.Position): Promise<vscode.Hover | undefined> {
    const model = this.model
    const file = this.fileOf(document)
    if (!model || !file) return undefined
    const line = document.lineAt(position.line)

    let name: string | undefined
    let dependency: Dependency | undefined
    const workspace = this.workspaceOf(document)
    if (workspace) {
      const found = declarations(document.getText()).find((d) => document.positionAt(d.start).line === position.line)
      dependency = found && workspace.dependencies.find((d) => d.key === found.key)
      name = found?.name
    } else if (model.node && SOURCES.includes(document.languageId)) {
      // The graph of a Python or Rust project says nothing about a JavaScript import.
      name = importedPackage(line.text)
      // Only on the module name, not on everything else the line holds.
      const column = name ? line.text.indexOf(name) : -1
      if (column < 0 || position.character < column - 1 || position.character > line.text.length) return undefined
    }
    if (!name) return undefined

    let detail: PackageDetail
    try {
      detail = model.details.get(name) ?? (await packageDetail(model.session, name))
    } catch {
      return undefined // Not installed, or deplens is stopping.
    }
    return new vscode.Hover(card(detail, dependency, model.vulnerable), line.range)
  }

  private paint(): void {
    for (const editor of vscode.window.visibleTextEditors) {
      this.paintManifest(editor)
      this.paintLine(editor)
    }
  }

  private paintManifest(editor: vscode.TextEditor): void {
    if (!this.manifestStyle) return
    const { document } = editor
    const workspace = this.workspaceOf(document)
    const options =
      workspace && enabled('inlineAnnotations')
        ? declarations(document.getText()).flatMap((declaration) => {
            const dependency = workspace.dependencies.find((d) => d.key === declaration.key)
            if (!dependency) return []
            const { line } = document.positionAt(declaration.start)
            return [after(document.lineAt(line), annotation(dependency), dependency.warning)]
          })
        : []
    editor.setDecorations(this.manifestStyle, options)
  }

  /** Says what the import on the current line resolves to. */
  private paintLine(editor: vscode.TextEditor): void {
    if (!this.lineStyle) return
    const { document, selection } = editor
    const options: vscode.DecorationOptions[] = []
    const file = this.fileOf(document)
    if (file && SOURCES.includes(document.languageId) && enabled('currentLine')) {
      const line = document.lineAt(selection.active.line)
      const name = importedPackage(line.text)
      const detail = name ? this.model?.details.get(name) : undefined
      const reference = detail?.usage?.references.find((r) => r.file === file && r.line === line.lineNumber + 1)
      if (detail && reference) {
        const files = detail.usage!.files
        const used = `imported by ${files} ${files === 1 ? 'file' : 'files'}`
        const text = [`${detail.name} ${reference.version}`, used, ...(detail.deprecated ? ['deprecated'] : [])]
        options.push(after(line, text.join(' · '), detail.deprecated !== undefined))
      }
    }
    editor.setDecorations(this.lineStyle, options)
  }

  /** The document's path in the repository deplens read. */
  private fileOf(document: vscode.TextDocument): string | undefined {
    if (!this.model || document.uri.scheme !== 'file') return undefined
    const file = relative(this.model.root.fsPath, document.uri.fsPath)
    // On Windows, a file on another drive comes back absolute.
    if (isAbsolute(file) || file === '..' || file.startsWith(`..${sep}`)) return undefined
    return file.split(sep).join('/')
  }

  private workspaceOf(document: vscode.TextDocument): Workspace | undefined {
    const file = this.fileOf(document)
    return file ? this.model?.workspaces.find((ws) => ws.manifest === file) : undefined
  }
}

function enabled(setting: 'codeLens' | 'inlineAnnotations' | 'currentLine'): boolean {
  return vscode.workspace.getConfiguration('deplens').get<boolean>(setting, true)
}

function after(line: vscode.TextLine, text: string, warning: boolean): vscode.DecorationOptions {
  const end = line.range.end
  const color = new vscode.ThemeColor(warning ? 'editorWarning.foreground' : 'editorCodeLens.foreground')
  return { range: new vscode.Range(end, end), renderOptions: { after: { contentText: text, color } } }
}

/** The hover of a dependency, with what can be done about it. */
function card(detail: PackageDetail, dependency?: Dependency, vulnerable: VulnerableItem[] = []): vscode.MarkdownString {
  const text = new vscode.MarkdownString('', true)
  // Only these two links run; the rest of the text comes from the lockfile.
  text.isTrusted = { enabledCommands: ['deplens.planChange', 'deplens.openPackage'] }
  text.appendMarkdown('$(package) **')
  text.appendText(`${detail.name} ${dependency?.version ?? detail.versions.join(', ')}`)
  text.appendMarkdown('**\n\n')
  if (dependency) {
    for (const note of dependency.notes) {
      text.appendMarkdown('$(warning) ')
      text.appendText(note)
      text.appendMarkdown('\n\n')
    }
  }
  // Advisory texts come from OSV.dev or Snyk: shown as text, never as markdown.
  const versions = dependency ? [dependency.version] : detail.versions
  for (const item of vulnerable.filter((v) => v.name === detail.name && versions.includes(v.version))) {
    for (const a of item.advisories.slice(0, 5)) {
      text.appendMarkdown('$(shield) ')
      text.appendText(`${a.severity.toUpperCase()} ${[a.id, ...a.aliases].join(', ')}: ${a.summary}${a.fixed ? ` (fixed in ${a.fixed})` : ''}`)
      text.appendMarkdown('\n\n')
    }
    if (item.advisories.length > 5) text.appendMarkdown(`and ${item.advisories.length - 5} more advisories.\n\n`)
  }
  if (detail.deprecated) {
    text.appendText(`Deprecated: ${detail.deprecated}`)
    text.appendMarkdown('\n\n')
  }
  const files = detail.usage?.files
  if (files !== undefined) text.appendMarkdown(`Imported by ${files} ${files === 1 ? 'file' : 'files'}.\n\n`)
  text.appendMarkdown('Why it is installed:')
  text.appendCodeblock(whyChains(detail).join('\n') || 'Nothing depends on it.', 'text')

  const argument = encodeURIComponent(JSON.stringify([{ packageName: detail.name, change: dependency?.change, plans: dependency?.plans }]))
  const fix = dependency?.plans?.[0]
  text.appendMarkdown(
    `[$(${fix ? 'shield' : 'git-compare'}) ${fix ? 'Plan the fix' : 'Plan a change'}](command:deplens.planChange?${argument}) &nbsp; ` +
      `[$(link-external) Show in dashboard](command:deplens.openPackage?${argument})`,
  )
  return text
}
