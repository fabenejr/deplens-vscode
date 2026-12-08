import { spawn } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'

export interface Session {
  /** Loopback origin, without a trailing slash. */
  origin: string
  token: string
}

export interface StartOptions {
  command: string
  args: string[]
  cwd: string
  /** Receives the process output line by line, with the token removed. */
  log: (line: string) => void
  /** Called when the server stops on its own after it was ready. */
  onExit: (code: number | null) => void
  timeoutMs?: number
}

export interface RunningServer {
  ready: Promise<Session>
  stop: () => Promise<void>
}

// deplens 0.1 announces itself with "open: http://127.0.0.1:PORT/#token=HEX".
const ANNOUNCEMENT = /^open: (http:\/\/127\.0\.0\.1:\d{1,5})\/#token=([0-9a-f]{64})$/

export function redact(line: string): string {
  return line.replace(/token=[0-9a-f]+/g, 'token=<redacted>')
}

/** Starts a deplens server and resolves `ready` once it prints its address. */
export function startServer({ command, args, cwd, log, onExit, timeoutMs = 120_000 }: StartOptions): RunningServer {
  const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  let stopping = false
  // 'close' also follows a failed spawn.
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()))

  const ready = new Promise<Session>((resolve, reject) => {
    let started = false
    let lastError = ''
    const timer = setTimeout(() => {
      reject(new Error(`deplens did not start within ${Math.round(timeoutMs / 1000)}s.`))
      child.kill()
    }, timeoutMs)

    forEachLine(child.stdout, (line) => {
      log(redact(line))
      const match = ANNOUNCEMENT.exec(line)
      if (!match || started) return
      started = true
      clearTimeout(timer)
      resolve({ origin: match[1]!, token: match[2]! })
    })
    forEachLine(child.stderr, (line) => {
      lastError = line
      log(redact(line))
    })

    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      if (!started) reject(new Error(redact(lastError) || `deplens exited with code ${code} before it was ready.`))
      else if (!stopping) onExit(code)
    })
  })

  return {
    ready,
    stop: async () => {
      stopping = true
      child.kill()
      await closed
    },
  }
}

function forEachLine(stream: NodeJS.ReadableStream | null, handle: (line: string) => void): void {
  if (!stream) return
  const decoder = new StringDecoder('utf8')
  let pending = ''
  stream.on('data', (chunk: Buffer) => {
    const lines = (pending + decoder.write(chunk)).split('\n')
    pending = lines.pop() ?? ''
    for (const line of lines) handle(line.replace(/\r$/, ''))
  })
  stream.on('end', () => {
    pending += decoder.end()
    if (pending) handle(pending)
  })
}
