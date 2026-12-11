import * as vscode from 'vscode'
import { sameLaunch, type Launch } from './ai.ts'
import { AIConfig } from './aisettings.ts'
import { Annotations, type Model } from './annotations.ts'
import type { PackageDetail } from './api-types.ts'
import { findBinary } from './binary.ts'
import { Changes } from './change.ts'
import { installedPackages, packageDetail, snapshot } from './client.ts'
import { workspaces } from './deps.ts'
import { DashboardPanel, externalUrl, openUrl } from './dashboard.ts'
import { DependencyTree } from './depstree.ts'
import { hasLockfile, LOCKFILES, registerMcp } from './mcp.ts'
import { menuItems, statusText, statusTooltip, TOOLTIP_COMMANDS, type Count, type ServerState } from './menu.ts'
import { groupProblems, vulnerabilityNotice, type Problem } from './problems.ts'
import { startCompatible, type CompatibleServer, type Session } from './server.ts'
import { diagnostics, openLocation, problemOf, ProblemTree } from './views.ts'
import { vulnSourceFlags } from './vulnsource.ts'

interface Active {
  folder: vscode.WorkspaceFolder
  server: CompatibleServer
  watcher: vscode.FileSystemWatcher
  /** The AI settings it was started with. */
  ai: Launch
}

let active: Active | undefined
let output: vscode.OutputChannel
let status: vscode.StatusBarItem
let problems: vscode.DiagnosticCollection
let view: vscode.TreeView<unknown>
let changes: Changes
let dashboard: DashboardPanel
let aiConfig: AIConfig
let state: ServerState = 'stopped'
let noPlan = false
// The problems last shown, per group, for the status bar.
let counts: Count[] = []
const tree = new ProblemTree()
const dependencyTree = new DependencyTree()
const annotations = new Annotations()
// Only the newest refresh is shown.
let generation = 0
let pending: NodeJS.Timeout | undefined

export function activate(context: vscode.ExtensionContext) {
  output = vscode.window.createOutputChannel('deplens')
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left)
  status.command = 'deplens.showMenu'
  status.name = 'deplens'
  problems = vscode.languages.createDiagnosticCollection('deplens')
  view = vscode.window.createTreeView('deplens.problems', { treeDataProvider: tree })
  aiConfig = new AIConfig(context.secrets)
  dashboard = new DashboardPanel(context.extensionUri, () => {
    void start(context)
      .then((session) => session && openDashboard(session))
      .catch(report)
  })
  changes = new Changes(async () => {
    const session = await start(context)
    return session && active ? { session, root: active.folder.uri } : undefined
  })
  setStatus('stopped')
  status.show()

  const command = (name: string, run: (...args: never[]) => Promise<unknown>) =>
    vscode.commands.registerCommand(name, (...args: never[]) => run(...args).catch(report))

  context.subscriptions.push(
    output,
    status,
    problems,
    view,
    changes.register(),
    registerMcp(
      () => binaryPath(context),
      vulnerabilityFlags,
      (line) => output.appendLine(line),
    ),
    command('deplens.planChange', (problem?: Problem) => changes.plan(problem)),
    command('deplens.showPlanDiff', () => changes.showDiff()),
    command('deplens.explainUpgrade', () => changes.explain()),
    command('deplens.sendToAI', (uri?: vscode.Uri, confirmed?: unknown) => changes.sendToAI(uri, confirmed)),
    command('deplens.applyPlan', () => changes.apply()),
    command('deplens.discardPlan', async () => changes.clear()),
    annotations.register(),
    vscode.languages.registerCodeActionsProvider(
      { scheme: 'file', pattern: '**/package.json' },
      { provideCodeActions: (_document, _range, context) => quickFixes(context) },
      { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] },
    ),
    vscode.workspace.onDidChangeConfiguration(async (event) => {
      // The source is a flag of the server: start it again with the new one.
      if (event.affectsConfiguration('deplens.vulnerabilities.source') && active) await restart(context).catch(report)
    }),
    vscode.window.registerTreeDataProvider('deplens.dependencies', dependencyTree),
    command('deplens.start', () => start(context)),
    command('deplens.stop', stop),
    command('deplens.restart', () => restart(context)),
    command('deplens.refresh', refresh),
    command('deplens.openDashboard', async () => {
      const session = await start(context)
      if (session) await openDashboard(session)
    }),
    command('deplens.ai.configure', async () => {
      if ((await aiConfig.configure()) && active) await restart(context)
    }),
    command('deplens.ai.setKey', async () => {
      if ((await aiConfig.setKey(aiConfig.settings().provider || undefined)) && active) await restart(context)
    }),
    command('deplens.ai.clearKey', () => aiConfig.clearKey()),
    aiConfig.onDidChange(() => void offerRestart(context).catch(report)),
    command('deplens.openDashboardInBrowser', async () => {
      const session = await start(context)
      if (session) await openDashboard(session, undefined, 'browser')
    }),
    command('deplens.openPackage', async (problem: Problem) => {
      const session = await start(context)
      if (session) await openDashboard(session, problem.packageName)
    }),
    command('deplens.openLocation', openLocation),
    command('deplens.showOutput', async () => output.show()),
    command('deplens.showMenu', showMenu),
    command('deplens.openSettings', async () => {
      await vscode.commands.executeCommand('workbench.action.openSettings', '@ext:fabenejr.deplens-insights')
    }),
    command('deplens.openWalkthrough', async () => {
      await vscode.commands.executeCommand('workbench.action.openWalkthrough', 'fabenejr.deplens-insights#deplens.gettingStarted', false)
    }),
  )

  const folders = vscode.workspace.workspaceFolders ?? []
  const [folder] = folders
  if (
    folders.length === 1 &&
    folder &&
    // The view or a command also activates the extension, lockfile or not.
    hasLockfile(folder) &&
    vscode.workspace.getConfiguration('deplens').get<boolean>('autoStart', true)
  ) {
    // Not asked for, so a failure goes to the output only.
    void start(context, folder).catch((error: unknown) => output.appendLine(messageOf(error)))
  }
}

export async function deactivate(): Promise<void> {
  await stop()
}

/** Returns the running session, starting a server first when there is none. */
async function start(context: vscode.ExtensionContext, folder?: vscode.WorkspaceFolder): Promise<Session | undefined> {
  if (active) return active.server.ready

  folder ??= await pickFolder()
  // Another command may have started one while the picker was open.
  if (active) return (active as Active).server.ready
  if (!folder) return undefined

  const binary = binaryPath(context)
  output.appendLine(`Starting ${binary} for ${folder.uri.fsPath}`)

  // The AI provider and key set in the editor, if any; the key goes in the environment only.
  const ai = await aiConfig.launch()
  // Another command may have started one while the key was read.
  if (active) return (active as Active).server.ready
  if (ai.args.length > 0) output.appendLine(`AI provider from the editor settings: ${ai.args.join(' ')}`)
  if (ai.warning) {
    output.appendLine(ai.warning)
    void vscode.window.showWarningMessage(`deplens: ${ai.warning}`)
  }
  const vulnFlags = vulnerabilityFlags()
  // `ready` also covers the retry for an older deplens, so every caller can await it.
  const server = startCompatible({
    command: binary,
    args: ['ui', '-no-open', '-json', ...ai.args, '-dir', folder.uri.fsPath],
    // -embed lets the editor show the dashboard in a panel.
    // A deplens older than -vuln-source does not check vulnerabilities at all.
    optional: [['-embed'], vulnFlags],
    onDropped: (flag) => {
      if (flag === '-embed') return output.appendLine(`This deplens does not know ${flag}. The dashboard opens in the browser.`)
      const message = `This deplens does not know ${flag}, so it does not check for vulnerabilities.`
      output.appendLine(message)
      // Snyk was asked for by name, so say it where it is seen.
      if (vulnFlags.includes('snyk')) void vscode.window.showWarningMessage(`deplens: ${message}`)
    },
    cwd: folder.uri.fsPath,
    env: ai.env,
    log: (line) => output.appendLine(line),
    onExit: (code) => {
      reset()
      report(new Error(`The deplens server stopped (exit code ${code}).`))
    },
  })
  const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, `{${LOCKFILES.join(',')}}`))
  watcher.onDidChange(() => scheduleRefresh())
  watcher.onDidCreate(() => scheduleRefresh())
  watcher.onDidDelete(() => scheduleRefresh())
  const current: Active = { folder, server, watcher, ai }
  active = current
  setStatus('starting')

  try {
    const session = await server.ready
    if (active === current) {
      setStatus('running')
      void refresh().catch(report)
      if (server.has('-embed')) void dashboard.update(session)
      else dashboard.close()
    }
    return session
  } catch (error) {
    // Stopped by the user while starting: nothing to report.
    if (active !== current) return undefined
    reset()
    throw error
  }
}

/** Offers a restart when the running server does not have the current AI settings. */
async function offerRestart(context: vscode.ExtensionContext): Promise<void> {
  const current = active
  if (!current) return
  const ai = await aiConfig.launch()
  if (active !== current || sameLaunch(ai, current.ai)) return
  const choice = await vscode.window.showInformationMessage('deplens: restart to use the new AI settings?', 'Restart')
  if (choice) await restart(context)
}

async function restart(context: vscode.ExtensionContext): Promise<void> {
  const folder = active?.folder
  await stop()
  await start(context, folder)
}

function vulnerabilityFlags(): string[] {
  return vulnSourceFlags(vscode.workspace.getConfiguration('deplens').get<string>('vulnerabilities.source', 'osv'))
}

/** "Plan a Change" on a deplens diagnostic, with the fix first when there is one. */
function quickFixes(context: vscode.CodeActionContext): vscode.CodeAction[] {
  if (noPlan || state !== 'running') return []
  const actions: vscode.CodeAction[] = []
  for (const diagnostic of context.diagnostics) {
    const problem = problemOf.get(diagnostic)
    if (!problem || problem.change === false) continue
    const fix = problem.plans?.[0]
    const action = new vscode.CodeAction(fix ? `deplens: ${fix.label}…` : `deplens: Plan a change to ${problem.packageName}…`, vscode.CodeActionKind.QuickFix)
    action.diagnostics = [diagnostic]
    action.isPreferred = Boolean(fix)
    action.command = { command: 'deplens.planChange', title: action.title, arguments: [problem] }
    actions.push(action)
  }
  return actions
}

function binaryPath(context: vscode.ExtensionContext): string {
  return findBinary({
    configured: vscode.workspace.getConfiguration('deplens').get<string>('path', ''),
    extensionDir: context.extensionPath,
    path: process.env['PATH'],
    platform: process.platform,
  })
}

async function stop(): Promise<void> {
  const current = active
  if (!current) return
  reset()
  await current.server.stop()
  output.appendLine('Stopped.')
}

/** Forgets the server and everything it reported. */
function reset(): void {
  active?.watcher.dispose()
  active = undefined
  generation++
  clearTimeout(pending)
  problems.clear()
  tree.show(undefined, [])
  void dashboard.update(undefined)
  changes.clear()
  setNoPlan(false)
  counts = []
  view.message = undefined
  view.badge = undefined
  dependencyTree.show(undefined)
  annotations.show(undefined)
  setStatus('stopped')
}

function scheduleRefresh(delay = 1000): void {
  // A package manager writes the lockfile more than once.
  clearTimeout(pending)
  pending = setTimeout(() => void refresh().catch(report), delay)
}

/** Reads the problems again; deplens rereads a changed lockfile by itself. */
async function refresh(): Promise<void> {
  const current = active
  if (!current) return
  const mine = ++generation
  const read = async () => {
    const session = await current.server.ready
    const data = await snapshot(session)
    const groups = groupProblems(data)
    const details = await directDetails(session)
    const model: Model = {
      root: current.folder.uri,
      session,
      node: data.overview.ecosystem.manifest === 'package.json',
      workspaces: workspaces(data.overview, [...details.values()], groups),
      details,
      vulnerable: data.vulnerabilities?.items ?? [],
    }
    return { data, groups, model, found: await diagnostics(current.folder.uri, groups) }
  }
  const result = await read().catch((error: unknown) => {
    // Stopping the server fails the requests in flight: nothing to report.
    if (mine === generation) throw error
    return undefined
  })
  if (!result || mine !== generation) return
  const { data, groups, model, found } = result

  setNoPlan(!data.overview.capabilities.plan)
  problems.clear()
  problems.set(found)
  tree.show(current.folder.uri, groups)
  dependencyTree.show(model)
  annotations.show(model)
  counts = groups.map((g) => ({
    title: g.title,
    problems: g.problems.length,
    warnings: g.problems.filter((p) => p.severity === 'warning').length,
  }))
  const warnings = counts.reduce((sum, c) => sum + c.warnings, 0)
  setStatus('running')
  view.badge = warnings > 0 ? { value: warnings, tooltip: `${warnings} dependency warnings` } : undefined
  const notice = vulnerabilityNotice(data.vulnerabilities)
  view.message = data.overview.reloadError
    ? `Showing the last lockfile that could be read: ${data.overview.reloadError}`
    : (notice ?? (groups.length === 0 ? 'No problems found.' : undefined))
  // A long check answers "checking": ask again until it is done.
  if (data.vulnerabilities?.status === 'checking') scheduleRefresh(10_000)
}

/** The detail of every direct dependency, a few requests at a time. */
async function directDetails(session: Session): Promise<Map<string, PackageDetail>> {
  const names = [...new Set((await installedPackages(session)).filter((p) => p.direct).map((p) => p.name))]
  const details = new Map<string, PackageDetail>()
  for (let at = 0; at < names.length; at += 8) {
    const some = await Promise.all(names.slice(at, at + 8).map((name) => packageDetail(session, name)))
    for (const detail of some) details.set(detail.name, detail)
  }
  return details
}

async function pickFolder(): Promise<vscode.WorkspaceFolder | undefined> {
  const folders = vscode.workspace.workspaceFolders ?? []
  if (folders.length === 0) throw new Error('Open a folder with a lockfile first.')
  if (folders.length === 1) return folders[0]
  return vscode.window.showWorkspaceFolderPick({ placeHolder: 'Folder for deplens to analyze' })
}

/**
 * Opens the dashboard in an editor tab, or in the browser when asked or when it
 * cannot be framed: an older deplens, or VS Code running in a browser, which
 * deplens does not allow as a parent of its page.
 */
async function openDashboard(session: Session, packageName?: string, where?: 'browser'): Promise<void> {
  const inEditor =
    where !== 'browser' &&
    vscode.env.uiKind === vscode.UIKind.Desktop &&
    vscode.workspace.getConfiguration('deplens').get<string>('dashboard.openIn', 'editor') === 'editor'
  if (inEditor && active?.server.has('-embed')) return dashboard.show(session, packageName)
  // Forwards the port when the extension runs on a remote machine.
  await openUrl(await externalUrl(session, packageName))
}

function setStatus(next: ServerState): void {
  state = next
  void vscode.commands.executeCommand('setContext', 'deplens.state', state)
  const warnings = counts.reduce((sum, c) => sum + c.warnings, 0)
  status.text = statusText(state, warnings)
  const tooltip = new vscode.MarkdownString(statusTooltip(state, counts, active?.folder.name), true)
  // Only the links the tooltip is built with may run a command.
  tooltip.isTrusted = { enabledCommands: [...TOOLTIP_COMMANDS] }
  status.tooltip = tooltip
}

/** Hides "Plan a Change" once deplens says it cannot plan for this project. */
function setNoPlan(value: boolean): void {
  noPlan = value
  void vscode.commands.executeCommand('setContext', 'deplens.noPlan', value)
}

/** The main actions that work right now, in one list. */
async function showMenu(): Promise<void> {
  const items = menuItems({ server: state, noPlan, ...changes.state }).map((item) => ({
    label: `$(${item.icon}) ${item.label}`,
    detail: item.detail,
    command: item.command,
  }))
  const where = active ? ` · ${active.folder.name}` : ''
  const picked = await vscode.window.showQuickPick(items, {
    title: `deplens${where}`,
    placeHolder: 'Choose an action',
    matchOnDetail: true,
  })
  if (picked) await vscode.commands.executeCommand(picked.command)
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function report(error: unknown): void {
  output.appendLine(messageOf(error))
  void vscode.window.showErrorMessage(`deplens: ${messageOf(error)}`, 'Show Output').then((choice) => {
    if (choice) output.show()
  })
}
