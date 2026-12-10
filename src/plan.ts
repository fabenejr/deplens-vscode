import type { AIReport, DiffLine, Explanation, Plan } from './api-types.ts'

const STALE = 'The files changed since the plan was made; plan the change again.'

/**
 * Rebuilds the file a plan would write from the current one and the diff
 * deplens sent, which leaves out the unchanged lines far from a change.
 */
export function planned(before: string, diff: DiffLine[]): string {
  const eol = before.includes('\r\n') ? '\r\n' : '\n'
  const lines = before.split(/\r?\n/)
  const newline = lines.length > 1 && lines.at(-1) === ''
  if (newline || before === '') lines.pop()

  const after: string[] = []
  let at = 0
  const take = (count: number) => {
    if (!(count >= 0) || at + count > lines.length) throw new Error(STALE)
    const taken = lines.slice(at, at + count)
    at += count
    return taken
  }
  for (const line of diff) {
    if (line.op === '+') {
      after.push(line.text)
    } else if (line.op === '~') {
      // The text reads "12 unchanged lines".
      for (const kept of take(Number.parseInt(line.text, 10))) after.push(kept)
    } else {
      if (take(1)[0] !== line.text) throw new Error(STALE)
      if (line.op === '=') after.push(line.text)
    }
  }
  for (const rest of take(lines.length - at)) after.push(rest)
  return after.join(eol) + (after.length > 0 && (newline || before === '') ? eol : '')
}

/** What a plan does, in one line. */
export function verdict({ files, versions, introduced, fixed, code }: Plan): string {
  const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
  const parts = [count(files.length, 'file'), count(versions.length, 'version change')]
  if (fixed.length > 0) parts.push(`${count(fixed.length, 'problem')} fixed`)
  if (introduced.length > 0) parts.push(`${count(introduced.length, 'problem')} introduced`)
  const breaking = code.filter((c) => c.breaks).length
  if (breaking > 0) parts.push(`imports break in ${count(breaking, 'workspace')}`)
  return parts.join(', ')
}

/** The document shown before anything may be sent to an AI provider. */
export function evidenceText({ evidence, payload, provider }: Explanation): string {
  const chars = (payload.system.length + payload.prompt.length).toLocaleString('en-US')
  const header = [`${evidence.package} ${evidence.from} → ${evidence.to}`, '']
  if (provider) {
    header.push(
      `Nothing has been sent to the AI yet. If you choose "Send", deplens sends the ${chars} characters`,
      `below the line, and nothing else, to ${provider.name} (${provider.model}).`,
    )
  } else {
    header.push(
      'No AI provider is configured; set one up in the AI settings of the deplens dashboard.',
      'Below the line is the evidence a provider would receive.',
    )
  }
  // An older deplens sends no advisories.
  const advisories = evidence.advisories ?? []
  if (advisories.length > 0) {
    const fixed = advisories.filter((a) => a.known && a.fixedByUpgrade).length
    header.push(`Security: ${evidence.from} has ${advisories.length} known ${advisories.length === 1 ? 'vulnerability' : 'vulnerabilities'}; ${evidence.to} fixes ${fixed} of them.`)
    for (const a of advisories) {
      const verdict = !a.known ? 'unknown' : a.fixedByUpgrade ? 'fixed' : a.fixed ? `not fixed, first fixed in ${a.fixed}` : 'not fixed, no fix known'
      header.push(`  [${a.ref}] ${a.severity} ${a.id}: ${a.summary} (${verdict})`)
    }
  }
  for (const note of evidence.notes) header.push(`Note: ${note}`)
  if (evidence.omittedVersions > 0) header.push(`Note: ${evidence.omittedVersions} patch releases left out to keep this short.`)
  return [...header, '', '─'.repeat(72), '', payload.system, '', payload.prompt, ''].join('\n')
}

export function reportText(name: string, { summary, items, provider, model, cached }: AIReport): string {
  const lines = [
    `${name}: summary by ${provider} ${model}${cached ? ', saved from an earlier request' : ''}`,
    'The ids point at the evidence; a claim without one is the model’s guess.',
    '',
    summary,
    '',
  ]
  for (const item of items) {
    const source = item.guess ? 'guess, no evidence cited' : item.citations.join(', ')
    lines.push(`- [${item.severity}] ${item.claim} (${source})`)
  }
  return `${lines.join('\n')}\n`
}
