// What the status bar and the actions menu show, without the editor API so it can be tested.

export type ServerState = 'stopped' | 'starting' | 'running'

export interface MenuState {
  server: ServerState
  /** deplens said it cannot plan for this project. */
  noPlan: boolean
  hasPlan: boolean
  canApply: boolean
  canExplain: boolean
}

export interface MenuItem {
  command: string
  label: string
  detail: string
  /** A codicon name. */
  icon: string
}

/** The actions that work in this state, most useful first. */
export function menuItems(state: MenuState): MenuItem[] {
  const items: MenuItem[] = []
  const add = (command: string, icon: string, label: string, detail: string) =>
    items.push({ command, icon, label, detail })
  const running = state.server === 'running'

  if (state.server === 'stopped') add('deplens.start', 'play', 'Start deplens', 'Analyze the dependencies of this folder')
  if (state.server !== 'stopped') {
    add('deplens.openDashboard', 'globe', 'Open Dashboard', 'Graph, versions and problems in an editor tab')
    add('deplens.openDashboardInBrowser', 'link-external', 'Open Dashboard in Browser', 'The same dashboard in your web browser')
  }
  if (running) add('deplens.refresh', 'refresh', 'Refresh Problems', 'Read the lockfile and the problems again')
  if (running && !state.noPlan) {
    add('deplens.planChange', 'git-compare', 'Plan a Change…', 'Simulate an update, removal or alignment before writing anything')
  }
  if (state.hasPlan) {
    add('deplens.showPlanDiff', 'diff', 'Show Planned Diff', 'What the planned change writes')
    if (state.canApply) add('deplens.applyPlan', 'git-commit', 'Apply Planned Change…', 'Commit it on a new branch, after you confirm')
    if (state.canExplain) add('deplens.explainUpgrade', 'question', 'Explain Upgrade…', 'The evidence for the upgrade, to read or send to AI')
    add('deplens.discardPlan', 'close', 'Discard Plan', 'Forget the planned change')
  }
  if (state.server !== 'stopped') {
    add('deplens.restart', 'debug-restart', 'Restart deplens', 'Stop and start the server again')
    add('deplens.stop', 'debug-stop', 'Stop deplens', 'Stop the server for this window')
  }
  add('deplens.showOutput', 'output', 'Show Output', 'The server log')
  add('deplens.ai.configure', 'sparkle', 'Configure AI Provider…', 'The provider, model and key used to explain upgrades')
  add('deplens.openSettings', 'gear', 'Open Settings', 'Configure deplens')
  add('deplens.openWalkthrough', 'book', 'Get Started', 'A short tour of what deplens does')
  return items
}

export interface Count {
  title: string
  problems: number
  warnings: number
}

/** The text of the status bar item. */
export function statusText(state: ServerState, warnings: number): string {
  if (state === 'starting') return '$(sync~spin) deplens'
  if (state === 'stopped') return '$(circle-slash) deplens'
  return warnings > 0 ? `$(warning) deplens ${warnings}` : '$(package) deplens'
}

/** The commands the status bar tooltip links to; nothing else may run from it. */
export const TOOLTIP_COMMANDS = [
  'deplens.start',
  'deplens.openDashboard',
  'deplens.refresh',
  'deplens.restart',
  'deplens.showOutput',
] as const

/** The Markdown of the status bar tooltip. */
export function statusTooltip(state: ServerState, counts: Count[], folder?: string): string {
  const lines: string[] = []
  const where = folder ? ` for ${escapeMarkdown(folder)}` : ''
  if (state === 'stopped') {
    lines.push('**deplens** is not running.', '', '[$(play) Start](command:deplens.start)')
  } else if (state === 'starting') {
    lines.push(`**deplens** is starting${where}…`)
  } else {
    lines.push(`**deplens** is running${where}.`, '')
    const found = counts.filter((c) => c.problems > 0)
    if (found.length === 0) lines.push('No problems found.')
    for (const c of found) {
      const warnings = c.warnings > 0 ? ` (${c.warnings} ${c.warnings === 1 ? 'warning' : 'warnings'})` : ''
      lines.push(`- ${escapeMarkdown(c.title)}: ${c.problems}${warnings}`)
    }
    lines.push(
      '',
      [
        '[$(globe) Open Dashboard](command:deplens.openDashboard)',
        '[$(refresh) Refresh](command:deplens.refresh)',
        '[$(debug-restart) Restart](command:deplens.restart)',
      ].join(' · '),
    )
  }
  lines.push('', '[$(output) Show Output](command:deplens.showOutput) · Click for all actions')
  return lines.join('\n')
}

function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_{}[\]()#+\-.!|<>]/g, '\\$&')
}
