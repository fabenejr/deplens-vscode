import { relative, sep } from 'node:path'
import * as vscode from 'vscode'
import type { ExplainTarget, Plan, PlanRequest } from './api-types.ts'
import { applyPlan, createPlan, explain, explainAI, installedPackages, overview } from './client.ts'
import { evidenceText, planned, reportText, verdict } from './plan.ts'
import type { Problem } from './problems.ts'
import type { Session } from './server.ts'
import { fileUri } from './views.ts'

export interface Connection {
  session: Session
  root: vscode.Uri
}

const SCHEMES = ['deplens-diff', 'deplens-evidence', 'deplens-report'] as const

const OPERATIONS: Record<PlanRequest['kind'], { label: string; description: string }> = {
  update: { label: 'Update', description: 'Set a new range where it is declared' },
  align: { label: 'Align', description: 'One range for every workspace' },
  remove: { label: 'Remove', description: 'Take it out of the workspaces' },
  replace: { label: 'Replace', description: 'Swap it for another package' },
  catalog: { label: 'Move to the catalog', description: 'Move the range to the pnpm catalog' },
}

interface CurrentPlan extends Connection {
  plan: Plan
  /** What `vscode.diff` takes, for each file with a diff. */
  diffs: { path: string; file: vscode.Uri; before: vscode.Uri; after: vscode.Uri }[]
}

/** What was shown to the user, which is all that may be sent. */
interface Shown {
  current: CurrentPlan
  name: string
  payloadHash: string
  provider: string
  model: string
}

interface Node {
  label: string
  description?: string
  icon?: string
  command?: vscode.Command
  children?: Node[]
}

/** Holds the one plan being looked at: its tree, its documents and what may be done with it. */
export class Changes implements vscode.TreeDataProvider<Node>, vscode.TextDocumentContentProvider {
  private readonly treeChanged = new vscode.EventEmitter<void>()
  readonly onDidChangeTreeData = this.treeChanged.event
  private readonly documentChanged = new vscode.EventEmitter<vscode.Uri>()
  readonly onDidChange = this.documentChanged.event
  private readonly documents = new Map<string, string>()
  private readonly shown = new Map<string, Shown>()
  private current: CurrentPlan | undefined
  // One apply or AI request at a time.
  private busy = false
  // Moves on when the server stops, so late answers are dropped.
  private generation = 0
  private readonly connect: () => Promise<Connection | undefined>

  constructor(connect: () => Promise<Connection | undefined>) {
    this.connect = connect
  }

  register(): vscode.Disposable {
    return vscode.Disposable.from(
      vscode.window.registerTreeDataProvider('deplens.plan', this),
      ...SCHEMES.map((scheme) => vscode.workspace.registerTextDocumentContentProvider(scheme, this)),
    )
  }

  /** What may be done with the plan being looked at. */
  get state(): { hasPlan: boolean; canApply: boolean; canExplain: boolean } {
    const current = this.current
    return {
      hasPlan: current !== undefined,
      canApply: current !== undefined && !current.plan.applied,
      canExplain: (current?.plan.explainable.length ?? 0) > 0,
    }
  }

  /** Forgets the plan: deplens keeps plans in memory, so they end with it. */
  clear(): void {
    this.generation++
    this.documents.clear()
    this.shown.clear()
    this.show(undefined)
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.documents.get(uri.toString()) ?? 'This deplens document is no longer available.'
  }

  /** Asks what to change, simulates it and shows the diff. */
  async plan(problem?: Problem): Promise<void> {
    requireTrust()
    const connection = await this.connect()
    if (!connection) return
    const mine = this.generation
    const request = await ask(connection.session, problem)
    if (!request || mine !== this.generation) return

    const plan = await progress(`planning ${OPERATIONS[request.kind].label.toLowerCase()} of ${request.package}`, (cancel) =>
      createPlan(connection.session, request, cancel),
    )
    if (!plan || mine !== this.generation) return

    const diffs: CurrentPlan['diffs'] = []
    const changed = plan.files.filter((f) => !f.lockfile)
    // Only files the editor found itself are read, never a path as deplens spelled it.
    for (const file of await manifests(connection.root)) {
      const path = relative(connection.root.fsPath, file.fsPath).split(sep).join('/')
      const change = changed.find((f) => f.path === path)
      if (!change) continue
      // The bytes on disk, not an unsaved buffer: that is what deplens read.
      const before = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await vscode.workspace.fs.readFile(file))
      diffs.push({
        path,
        file,
        before: this.document('deplens-diff', `${plan.id}/before/${path}`, before),
        after: this.document('deplens-diff', `${plan.id}/after/${path}`, planned(before, change.diff)),
      })
    }
    // A diff with a file missing would hide part of what applying writes.
    if (diffs.length < changed.length) throw new Error('The plan changes a file that is not a manifest of this folder.')
    if (mine !== this.generation) return
    this.show({ ...connection, plan, diffs })
    await vscode.commands.executeCommand('deplens.plan.focus')
    await this.showDiff()
  }

  async showDiff(): Promise<void> {
    if (!this.current) return
    const { plan, diffs } = this.current
    const [first] = diffs
    const title = `${plan.title} (planned)`
    if (!first) {
      void vscode.window.showInformationMessage(`deplens: ${plan.title} changes only the lockfile.`)
    } else if (diffs.length === 1) {
      await vscode.commands.executeCommand('vscode.diff', first.before, first.after, title)
    } else {
      await vscode.commands.executeCommand(
        'vscode.changes',
        title,
        diffs.map(({ file, before, after }) => [file, before, after]),
      )
    }
  }

  /** Commits the plan on a new branch, after the user confirms. */
  async apply(): Promise<void> {
    requireTrust()
    const current = this.current
    if (!current || current.plan.applied || this.busy) return
    const { plan, root, session } = current
    const written = new Set(plan.files.flatMap((f) => fileUri(root, f.path)?.toString() ?? []))
    const unsaved = vscode.workspace.textDocuments.filter((d) => d.isDirty && written.has(d.uri.toString()))
    if (unsaved.length > 0) {
      throw new Error(`Save or revert ${unsaved.map((d) => vscode.workspace.asRelativePath(d.uri)).join(', ')} first.`)
    }

    this.busy = true
    try {
      const button = 'Commit on a New Branch'
      const choice = await vscode.window.showWarningMessage(
        `${plan.title}?`,
        {
          modal: true,
          detail: [
            'deplens creates a branch, switches to it, writes these files and runs git commit with your hooks:',
            ...plan.files.map((f) => `• ${f.path} (+${f.added} −${f.removed})`),
            '',
            `${verdict(plan)}.`,
            'The working tree must have no uncommitted changes. Packages are not installed.',
          ].join('\n'),
        },
        button,
      )
      if (choice !== button || this.current !== current) return

      // No cancel button: the server would be interrupted halfway through git.
      const result = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `deplens: applying ${plan.title}` },
        () => applyPlan(session, plan.id),
      )
      if (this.current === current) this.show({ ...current, plan: { ...plan, applied: result } })
      void vscode.window
        .showInformationMessage(
          `deplens committed ${result.commit} on ${result.branch}, from ${result.base}. Run "${result.next}" to install, then your tests.`,
          'Copy Command',
        )
        .then((copy) => copy && vscode.env.clipboard.writeText(result.next))
    } finally {
      this.busy = false
    }
  }

  /** Shows the evidence for an upgrade, and exactly what an AI provider would get. */
  async explain(): Promise<void> {
    const current = this.current
    if (!current) return
    const target = await pickTarget(current.plan.explainable)
    if (!target) return
    const { package: name } = target

    const explanation = await progress(`gathering what changes in ${name}`, (cancel) =>
      explain(current.session, current.plan.id, name, cancel),
    )
    if (!explanation || this.current !== current) return

    const { provider, report, payload } = explanation
    const key = `${current.plan.id}/${name}.txt`
    const uri = this.document('deplens-evidence', key, evidenceText(explanation))
    this.shown.delete(uri.toString())
    await open(uri)
    // A summary of this very payload exists: nothing has to be sent.
    if (report) return open(this.document('deplens-report', key, reportText(name, report)))
    if (!provider) return
    this.shown.set(uri.toString(), { current, name, payloadHash: payload.hash, provider: provider.name, model: provider.model })
    const send = `Send to ${provider.model}`
    // Not awaited: the document has to stay readable while the question is open.
    void vscode.window
      .showInformationMessage(`deplens: send what is shown to ${provider.name} (${provider.model})?`, send)
      .then((choice) => choice && vscode.commands.executeCommand('deplens.sendToAI', uri, true))
  }

  /** Sends what an evidence document shows. `confirmed` skips asking again. */
  async sendToAI(uri = vscode.window.activeTextEditor?.document.uri, confirmed?: unknown): Promise<void> {
    const shown = uri && this.shown.get(uri.toString())
    if (!shown || this.current !== shown.current) throw new Error('Look up the explanation again before sending it.')
    const { current, name, payloadHash, provider, model } = shown
    if (confirmed !== true) {
      const button = `Send to ${model}`
      const choice = await vscode.window.showWarningMessage(
        `Send the evidence for ${name} to ${provider} (${model})?`,
        { modal: true },
        button,
      )
      if (choice !== button) return
    }
    if (this.current !== current || this.busy) return

    this.busy = true
    try {
      const report = await progress(`waiting for ${model}`, (cancel) =>
        explainAI(current.session, current.plan.id, { package: name, payloadHash, provider, model }, cancel),
      )
      if (!report || this.current !== current) return
      await open(this.document('deplens-report', `${current.plan.id}/${name}.txt`, reportText(name, report)))
    } finally {
      this.busy = false
    }
  }

  getChildren(node?: Node): Node[] {
    if (node) return node.children ?? []
    return this.current ? planNodes(this.current) : []
  }

  getTreeItem(node: Node): vscode.TreeItem {
    const item = new vscode.TreeItem(
      node.label,
      node.children ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.None,
    )
    if (node.description) {
      item.description = node.description
      // A plain string: the text comes from the repository and is not Markdown.
      item.tooltip = `${node.label}\n${node.description}`
    }
    if (node.icon) item.iconPath = new vscode.ThemeIcon(node.icon)
    if (node.command) item.command = node.command
    return item
  }

  private show(current: CurrentPlan | undefined): void {
    this.current = current
    const set = (key: string, value: boolean) => void vscode.commands.executeCommand('setContext', key, value)
    const { hasPlan, canApply, canExplain } = this.state
    set('deplens.hasPlan', hasPlan)
    set('deplens.canApply', canApply)
    set('deplens.canExplain', canExplain)
    this.treeChanged.fire()
  }

  private document(scheme: (typeof SCHEMES)[number], path: string, text: string): vscode.Uri {
    const uri = vscode.Uri.from({ scheme, path: `/${path}` })
    this.documents.set(uri.toString(), text)
    this.documentChanged.fire(uri)
    return uri
  }
}

/** The files of the folder a plan may rewrite. */
function manifests(root: vscode.Uri): Thenable<vscode.Uri[]> {
  const pattern = new vscode.RelativePattern(root, '**/{package.json,pnpm-workspace.yaml,pyproject.toml,Cargo.toml}')
  return vscode.workspace.findFiles(pattern, '**/node_modules/**')
}

function planNodes({ plan, diffs, root }: CurrentPlan): Node[] {
  const group = (label: string, children: Node[]): Node[] =>
    children.length > 0 ? [{ label, description: String(children.length), children }] : []
  const applied: Node[] = plan.applied
    ? [{ label: `Committed ${plan.applied.commit} on ${plan.applied.branch}`, description: `run ${plan.applied.next}`, icon: 'check' }]
    : []

  return [
    { label: plan.title, description: verdict(plan), icon: 'git-compare' },
    ...applied,
    ...group(
      'Files',
      plan.files.map((file) => {
        const diff = diffs.find((d) => d.path === file.path)
        const node: Node = {
          label: file.path,
          description: `+${file.added} −${file.removed}${file.lockfile ? `, generated by ${plan.manager}` : ''}`,
          icon: file.lockfile ? 'lock' : 'diff',
        }
        if (diff) node.command = { command: 'vscode.diff', title: 'Show Diff', arguments: [diff.before, diff.after, file.path] }
        return node
      }),
    ),
    ...group(
      'Installed versions',
      plan.versions.map((v) => ({
        label: v.name,
        description: `${v.before.join(', ') || 'not installed'} → ${v.after.join(', ') || 'removed'}`,
      })),
    ),
    ...group(
      'Introduces',
      plan.introduced.map((p) => ({ label: p.subject, description: p.detail, icon: 'warning' })),
    ),
    ...group(
      'Fixes',
      plan.fixed.map((p) => ({ label: p.subject, description: p.detail, icon: 'check' })),
    ),
    ...group(
      'Code that imports what changes',
      plan.code.map((impact) => ({
        label: `${impact.package} in ${impact.workspace}`,
        description: impact.breaks ? 'will no longer resolve' : `${impact.files} file${impact.files === 1 ? '' : 's'}`,
        icon: impact.breaks ? 'error' : 'symbol-reference',
        children: impact.references.map((ref) => ({
          label: `${ref.file}:${ref.line}`,
          description: ref.symbols.join(', '),
          command: {
            command: 'deplens.openLocation',
            title: 'Open',
            arguments: [root, { file: ref.file, line: ref.line, message: '' }],
          },
        })),
      })),
    ),
  ]
}

function requireTrust(): void {
  // The extension is already disabled in untrusted workspaces; planning and
  // applying run the package manager, so they check again.
  if (!vscode.workspace.isTrusted) throw new Error('Trust this workspace to plan and apply changes.')
}

/** Asks for the change to plan; undefined when the user gave up. */
async function ask(session: Session, problem?: Problem): Promise<PlanRequest | undefined> {
  const { capabilities } = await overview(session)
  if (!capabilities.plan) throw new Error('deplens cannot plan changes for this project.')

  // A problem may come with the plan that fixes it, such as an update to a fixed version.
  if (problem?.plans?.length) {
    const other = { label: '$(edit) Another change…', detail: `Update, remove or replace ${problem.packageName} yourself`, request: undefined }
    const picked = await vscode.window.showQuickPick([...problem.plans.map((p) => ({ ...p, label: `$(shield) ${p.label}` })), other], {
      placeHolder: `Change ${problem.packageName}`,
      matchOnDetail: true,
    })
    if (!picked) return undefined
    if (picked.request) {
      if (!capabilities.operations.includes(picked.request.kind)) throw new Error(`deplens cannot ${picked.request.kind} packages in this project.`)
      return picked.request
    }
  }

  let name = problem?.packageName
  if (!name) {
    const direct = (await installedPackages(session)).filter((p) => p.direct)
    name = await vscode.window.showQuickPick([...new Set(direct.map((p) => p.name))], { placeHolder: 'Dependency to change' })
    if (!name) return undefined
  }

  const first = problem?.change || 'update'
  const kinds = [...capabilities.operations].sort((a, b) => Number(b === first) - Number(a === first))
  const operation = await vscode.window.showQuickPick(
    kinds.map((kind) => ({ id: kind, ...OPERATIONS[kind] })),
    { placeHolder: `Change ${name}` },
  )
  if (!operation) return undefined

  const request: PlanRequest = { kind: operation.id, package: name }
  if (operation.id === 'replace') {
    const replacement = await vscode.window.showInputBox({ prompt: `Package that replaces ${name}`, ignoreFocusOut: true })
    if (!replacement?.trim()) return undefined
    request.with = replacement.trim()
  }
  if (operation.id !== 'remove') {
    const latest = operation.id === 'update' || operation.id === 'replace'
    const spec = await vscode.window.showInputBox({
      prompt: `Version range for ${request.with ?? name}`,
      placeHolder: latest ? 'Leave empty for the latest version' : 'Leave empty for the newest range in use',
      ignoreFocusOut: true,
    })
    if (spec === undefined) return undefined
    if (spec.trim()) request.spec = spec.trim()
  }
  return request
}

async function pickTarget(targets: ExplainTarget[]): Promise<ExplainTarget | undefined> {
  if (targets.length < 2) return targets[0]
  const picked = await vscode.window.showQuickPick(
    targets.map((target) => ({ label: target.package, description: `${target.from} → ${target.to}`, target })),
    { placeHolder: 'Upgrade to explain' },
  )
  return picked?.target
}

/** Runs a request with a cancel button; undefined when the user cancelled. */
function progress<T>(title: string, run: (cancel: AbortSignal) => Promise<T>): Thenable<T | undefined> {
  return vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `deplens: ${title}`, cancellable: true },
    async (_, token) => {
      const controller = new AbortController()
      token.onCancellationRequested(() => controller.abort())
      try {
        return await run(controller.signal)
      } catch (error) {
        if (controller.signal.aborted) return undefined
        throw error
      }
    },
  )
}

async function open(uri: vscode.Uri): Promise<void> {
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri), { preview: false })
}
