import * as vscode from 'vscode'
import { Annotations, type Model } from './annotations.ts'
import type { PackageDetail } from './api-types.ts'
import { findBinary } from './binary.ts'
import { Changes } from './change.ts'
import { installedPackages, packageDetail, snapshot } from './client.ts'
import { workspaces } from './deps.ts'
import { DependencyTree } from './depstree.ts'
import { hasLockfile, LOCKFILES, registerMcp } from './mcp.ts'
import { groupProblems, type Problem } from './problems.ts'
import { startServer, type RunningServer, type Session } from './server.ts'
import { diagnostics, openLocation, ProblemTree } from './views.ts'

interface Active {
  folder: vscode.WorkspaceFolder
  server: RunningServer
  watcher: vscode.FileSystemWatcher
}

const INTEGRATED_BROWSER = 'workbench.action.browser.open'

let active: Active | undefined
let output: vscode.OutputChannel
let status: vscode.StatusBarItem
let problems: vscode.DiagnosticCollection
let view: vscode.TreeView<unknown>
let changes: Changes
const tree = new ProblemTree()
const dependencyTree = new DependencyTree()
const annotations = new Annotations()
// Only the newest refresh is shown.
let generation = 0
let pending: NodeJS.Timeout | undefined

export function activate(context: vscode.ExtensionContext) {
  output = vscode.window.createOutputChannel('deplens')
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left)
  status.command = 'deplens.openDashboard'
  problems = vscode.languages.createDiagnosticCollection('deplens')
  view = vscode.window.createTreeView('deplens.problems', { treeDataProvider: tree })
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
      (line) => output.appendLine(line),
    ),
    command('deplens.planChange', (problem?: Problem) => changes.plan(problem)),
    command('deplens.showPlanDiff', () => changes.showDiff()),
    command('deplens.explainUpgrade', () => changes.explain()),
    command('deplens.sendToAI', (uri?: vscode.Uri, confirmed?: unknown) => changes.sendToAI(uri, confirmed)),
    command('deplens.applyPlan', () => changes.apply()),
    command('deplens.discardPlan', async () => changes.clear()),
    annotations.register(),
    vscode.window.registerTreeDataProvider('deplens.dependencies', dependencyTree),
    command('deplens.start', () => start(context)),
    command('deplens.stop', stop),
    command('deplens.restart', async () => {
      const folder = active?.folder
      await stop()
      await start(context, folder)
    }),
    command('deplens.refresh', refresh),
    command('deplens.openDashboard', async () => {
      const session = await start(context)
      if (session) await openDashboard(session)
    }),
    command('deplens.openPackage', async (problem: Problem) => {
      const session = await start(context)
      if (session) await openDashboard(session, problem.packageName)
    }),
    command('deplens.openLocation', openLocation),
    command('deplens.showOutput', async () => output.show()),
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
  setStatus('starting')

  const server = startServer({
    command: binary,
    args: ['ui', '-no-open', '-json', '-dir', folder.uri.fsPath],
    cwd: folder.uri.fsPath,
    log: (line) => output.appendLine(line),
    onExit: (code) => {
      reset()
      report(new Error(`The deplens server stopped (exit code ${code}).`))
    },
  })
  const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, `{${LOCKFILES.join(',')}}`))
  watcher.onDidChange(scheduleRefresh)
  watcher.onDidCreate(scheduleRefresh)
  watcher.onDidDelete(scheduleRefresh)
  const current: Active = { folder, server, watcher }
  active = current

  try {
    const session = await server.ready
    if (active === current) {
      setStatus('running')
      void refresh().catch(report)
    }
    return session
  } catch (error) {
    // Stopped by the user while starting: nothing to report.
    if (active !== current) return undefined
    reset()
    throw error
  }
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
  changes.clear()
  view.message = undefined
  view.badge = undefined
  dependencyTree.show(undefined)
  annotations.show(undefined)
  setStatus('stopped')
}

function scheduleRefresh(): void {
  // A package manager writes the lockfile more than once.
  clearTimeout(pending)
  pending = setTimeout(() => void refresh().catch(report), 1000)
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
      workspaces: workspaces(data.overview, [...details.values()], groups),
      details,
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

  problems.clear()
  problems.set(found)
  tree.show(current.folder.uri, groups)
  dependencyTree.show(model)
  annotations.show(model)
  const warnings = groups.flatMap((g) => g.problems).filter((p) => p.severity === 'warning').length
  view.badge = warnings > 0 ? { value: warnings, tooltip: `${warnings} dependency warnings` } : undefined
  view.message = data.overview.reloadError
    ? `Showing the last lockfile that could be read: ${data.overview.reloadError}`
    : groups.length === 0
      ? 'No problems found.'
      : undefined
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

/** Opens the web UI of deplens, which draws the graph, in an editor tab or in the browser. */
async function openDashboard({ origin, token }: Session, packageName?: string): Promise<void> {
  // Forwards the port when the extension runs on a remote machine.
  const external = await vscode.env.asExternalUri(vscode.Uri.parse(origin))
  const query = packageName ? `?${new URLSearchParams({ package: packageName }).toString()}` : ''
  const url = `${external.toString(true).replace(/\/$/, '')}/${query}#token=${token}`
  // A real browser tab: deplens forbids being framed, so a webview cannot show it.
  // Older and compatible editors do not have it.
  const inEditor =
    vscode.workspace.getConfiguration('deplens').get<string>('openIn', 'editor') === 'editor' &&
    (await vscode.commands.getCommands(true)).includes(INTEGRATED_BROWSER)
  if (inEditor) {
    // The filter reuses the tab already showing this server.
    await vscode.commands.executeCommand(INTEGRATED_BROWSER, { url, reuseUrlFilter: `${new URL(url).origin}/**` })
    return
  }
  // A Uri would percent-encode the "=" and the web UI would not find the token.
  // openExternal passes a string through unchanged.
  await vscode.env.openExternal(url as unknown as vscode.Uri)
}

function setStatus(state: 'stopped' | 'starting' | 'running'): void {
  const icon = { stopped: '$(circle-outline)', starting: '$(sync~spin)', running: '$(circle-filled)' }[state]
  status.text = `${icon} deplens`
  status.tooltip = `deplens is ${state}. Click to show the graph.`
  void vscode.commands.executeCommand('setContext', 'deplens.state', state)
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
