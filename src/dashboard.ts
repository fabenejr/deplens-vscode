import { randomBytes } from 'node:crypto'
import * as vscode from 'vscode'
import { dashboardUrl, externalLink, framePage, stoppedPage } from './dashboard-html.ts'
import type { Session } from './server.ts'

/** The dashboard in an editor tab. */
export class DashboardPanel {
  private panel: vscode.WebviewPanel | undefined
  private packageName: string | undefined
  private readonly extensionUri: vscode.Uri
  private readonly start: () => void

  constructor(extensionUri: vscode.Uri, start: () => void) {
    this.extensionUri = extensionUri
    this.start = start
  }

  get isOpen(): boolean {
    return this.panel !== undefined
  }

  /** Opens the panel on the dashboard of session, or on one package. */
  async show(session: Session, packageName?: string): Promise<void> {
    this.packageName = packageName
    const panel = this.open()
    panel.webview.html = framePage(await externalUrl(session, packageName), nonce())
  }

  /** Follows a restarted server, or says it stopped. */
  async update(session: Session | undefined): Promise<void> {
    const panel = this.panel
    if (!panel) return
    panel.webview.html = session
      ? framePage(await externalUrl(session, this.packageName), nonce())
      : stoppedPage(nonce(), 'deplens is not running.')
  }

  /** Closes the panel, for a server that cannot be framed. */
  close(): void {
    this.panel?.dispose()
  }

  private open(): vscode.WebviewPanel {
    if (this.panel) {
      this.panel.reveal()
      return this.panel
    }
    const panel = vscode.window.createWebviewPanel(
      'deplens.dashboard',
      'deplens',
      vscode.ViewColumn.Active,
      // The frame keeps the dashboard's state while the tab is hidden.
      { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] },
    )
    panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'icon.png')
    panel.webview.onDidReceiveMessage((message: unknown) => {
      const link = externalLink(message)
      if (link) void openUrl(link)
      else if ((message as { type?: unknown } | null)?.type === 'deplens.start') this.start()
    })
    panel.onDidDispose(() => {
      if (this.panel === panel) this.panel = undefined
    })
    this.panel = panel
    return panel
  }
}

/** The dashboard address the editor can reach, forwarded on a remote machine. */
export async function externalUrl({ origin, token }: Session, packageName?: string): Promise<string> {
  const external = await vscode.env.asExternalUri(vscode.Uri.parse(origin))
  return dashboardUrl(external.toString(true), token, packageName)
}

/** Opens url in the browser as it is. */
export async function openUrl(url: string): Promise<void> {
  // A Uri would percent-encode characters such as the "=" of #token= and the
  // page would not find them. openExternal passes a string through unchanged.
  await vscode.env.openExternal(url as unknown as vscode.Uri)
}

function nonce(): string {
  return randomBytes(16).toString('base64url')
}
