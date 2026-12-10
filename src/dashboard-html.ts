// The page of the dashboard panel, without the editor API so it can be tested.
// The panel frames the page of the deplens server, which allows it only when
// started with -embed (deplens ADR-0026).

/** What the server's page posts when a link should open in the browser. */
export const OPEN_EXTERNAL = 'deplens.openExternal'

/** The address of the dashboard, with the token in the fragment the server never sees. */
export function dashboardUrl(base: string, token: string, packageName?: string): string {
  const query = packageName ? `?${new URLSearchParams({ package: packageName }).toString()}` : ''
  return `${base.replace(/\/$/, '')}/${query}#token=${token}`
}

/** The link the dashboard asked to open, when it is a web address. */
export function externalLink(message: unknown): string | undefined {
  if (typeof message !== 'object' || message === null) return undefined
  const { type, url } = message as Record<string, unknown>
  if (type !== OPEN_EXTERNAL || typeof url !== 'string') return undefined
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : undefined
  } catch {
    return undefined
  }
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

const STYLE = `
html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }
iframe { border: 0; width: 100%; height: 100%; display: block; }
.message { padding: 24px; font-family: var(--vscode-font-family); color: var(--vscode-foreground); }
button { margin-top: 12px; padding: 4px 12px; border: 0; cursor: pointer;
  color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
button:hover { background: var(--vscode-button-hoverBackground); }`

/** The panel showing the dashboard at url. Only the frame's origin may post to it. */
export function framePage(url: string, nonce: string): string {
  const origin = new URL(url).origin
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${escapeHtml(origin)}; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">${STYLE}</style>
</head>
<body>
<iframe id="dashboard" title="deplens dashboard" src="${escapeHtml(url)}" allow="clipboard-write"></iframe>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi()
const frame = document.getElementById('dashboard')
window.addEventListener('message', (event) => {
  if (event.origin !== ${JSON.stringify(origin)} || event.source !== frame.contentWindow) return
  vscode.postMessage(event.data)
})
</script>
</body>
</html>`
}

/** The panel while deplens is not running. */
export function stoppedPage(nonce: string, text: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">${STYLE}</style>
</head>
<body>
<div class="message">
<p>${escapeHtml(text)}</p>
<button id="start">Start deplens</button>
</div>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi()
document.getElementById('start').addEventListener('click', () => vscode.postMessage({ type: 'deplens.start' }))
</script>
</body>
</html>`
}
