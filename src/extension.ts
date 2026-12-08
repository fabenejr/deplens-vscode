import * as vscode from 'vscode'
import { findBinary } from './binary.ts'
import { startServer, type RunningServer, type Session } from './server.ts'

interface Active {
  folder: vscode.WorkspaceFolder
  server: RunningServer
}

let active: Active | undefined
let output: vscode.OutputChannel
let status: vscode.StatusBarItem

export function activate(context: vscode.ExtensionContext): void {
  output = vscode.window.createOutputChannel('deplens')
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left)
  status.command = 'deplens.openDashboard'
  setStatus('stopped')
  status.show()

  const command = (name: string, run: () => Promise<unknown>) =>
    vscode.commands.registerCommand(name, () => run().catch(report))

  context.subscriptions.push(
    output,
    status,
    command('deplens.start', () => start(context)),
    command('deplens.stop', stop),
    command('deplens.restart', async () => {
      const folder = active?.folder
      await stop()
      await start(context, folder)
    }),
    command('deplens.openDashboard', async () => {
      const session = await start(context)
      if (session) await openDashboard(session)
    }),
    command('deplens.showOutput', async () => output.show()),
  )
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

  const binary = findBinary({
    configured: vscode.workspace.getConfiguration('deplens').get<string>('path', ''),
    extensionDir: context.extensionPath,
    path: process.env['PATH'],
    platform: process.platform,
  })
  output.appendLine(`Starting ${binary} for ${folder.uri.fsPath}`)
  setStatus('starting')

  const server = startServer({
    command: binary,
    args: ['ui', '-no-open', '-dir', folder.uri.fsPath],
    cwd: folder.uri.fsPath,
    log: (line) => output.appendLine(line),
    onExit: (code) => {
      active = undefined
      setStatus('stopped')
      report(new Error(`The deplens server stopped (exit code ${code}).`))
    },
  })
  const current: Active = { folder, server }
  active = current

  try {
    const session = await server.ready
    if (active === current) setStatus('running')
    return session
  } catch (error) {
    // Stopped by the user while starting: nothing to report.
    if (active !== current) return undefined
    active = undefined
    setStatus('stopped')
    throw error
  }
}

async function stop(): Promise<void> {
  const current = active
  if (!current) return
  active = undefined
  setStatus('stopped')
  await current.server.stop()
  output.appendLine('Stopped.')
}

async function pickFolder(): Promise<vscode.WorkspaceFolder | undefined> {
  const folders = vscode.workspace.workspaceFolders ?? []
  if (folders.length === 0) throw new Error('Open a folder with a lockfile first.')
  if (folders.length === 1) return folders[0]
  return vscode.window.showWorkspaceFolderPick({ placeHolder: 'Folder for deplens to analyze' })
}

async function openDashboard({ origin, token }: Session): Promise<void> {
  // Forwards the port when the extension runs on a remote machine.
  const external = await vscode.env.asExternalUri(vscode.Uri.parse(origin))
  const url = `${external.toString(true).replace(/\/$/, '')}/#token=${token}`
  // A Uri would percent-encode the "=" and the web UI would not find the token.
  // openExternal passes a string through unchanged.
  await vscode.env.openExternal(url as unknown as vscode.Uri)
}

function setStatus(state: 'stopped' | 'starting' | 'running'): void {
  status.text = state === 'starting' ? '$(sync~spin) deplens' : state === 'running' ? '$(circle-filled) deplens' : '$(circle-outline) deplens'
  status.tooltip = `deplens is ${state}. Click to open the dashboard.`
}

function report(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error)
  output.appendLine(message)
  void vscode.window.showErrorMessage(`deplens: ${message}`, 'Show Output').then((choice) => {
    if (choice) output.show()
  })
}
