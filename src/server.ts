import { spawn } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import { APIVersion } from './api-types.ts'

export interface Session {
  /** Loopback origin, without a trailing slash. */
  origin: string
  token: string
}

export interface StartOptions {
  command: string
  args: string[]
  cwd: string
  /** Added to the environment of deplens, such as the AI key. Never logged. */
  env?: Record<string, string>
  /** Receives the messages deplens writes to stderr, line by line. */
  log: (line: string) => void
  /** Called when the server stops on its own after it was ready. */
  onExit: (code: number | null) => void
  timeoutMs?: number
}

export interface RunningServer {
  ready: Promise<Session>
  stop: () => Promise<void>
}

const TOO_OLD = 'This deplens is too old for the extension; version 0.2.0 or newer is needed.'

/** deplens does not know a flag, so it is older than the flag. */
export class UnsupportedFlag extends Error {
  readonly flag: string

  constructor(flag: string) {
    super(`This deplens does not know ${flag}; a newer version is needed.`)
    this.flag = flag
  }
}

export function redact(line: string): string {
  return line.replace(/token=[0-9a-f]+/g, 'token=<redacted>')
}

/** Reads the line `deplens ui -json` prints once it is listening (ADR-0025). */
export function parseSession(line: string): Session {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch {
    // The line carries the token, so it is never repeated in an error.
    throw new Error('deplens printed something other than its session.')
  }
  const { apiVersion, url, token } = (value ?? {}) as Record<string, unknown>
  if (apiVersion !== APIVersion) {
    throw new Error(`deplens speaks API version ${String(apiVersion)}; this extension needs ${APIVersion}.`)
  }
  if (typeof url !== 'string' || !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(url)) {
    throw new Error('deplens did not give a loopback address.')
  }
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) {
    throw new Error('deplens did not give a session token.')
  }
  return { origin: url, token }
}

/** Starts a deplens server and resolves `ready` once it prints its session. */
export function startServer({ command, args, cwd, env, log, onExit, timeoutMs = 120_000 }: StartOptions): RunningServer {
  const child = spawn(command, args, {
    cwd,
    env: env ? { ...process.env, ...env } : process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  let stopping = false
  // 'close' also follows a failed spawn.
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()))

  const ready = new Promise<Session>((resolve, reject) => {
    let started = false
    let answered = false
    let lastError = ''
    let tooOld = false
    let unknownFlag: string | undefined
    const fail = (error: Error) => {
      clearTimeout(timer)
      reject(error)
      child.kill()
    }
    const timer = setTimeout(() => fail(new Error(`deplens did not start within ${Math.round(timeoutMs / 1000)}s.`)), timeoutMs)

    forEachLine(child.stdout, (line) => {
      if (answered) return
      answered = true
      try {
        const session = parseSession(line)
        started = true
        clearTimeout(timer)
        resolve(session)
      } catch (error) {
        fail(error as Error)
      }
    })
    forEachLine(child.stderr, (line) => {
      lastError = line
      if (line.includes('flag provided but not defined: -json')) tooOld = true
      unknownFlag ??= /flag provided but not defined: (-[\w-]+)/.exec(line)?.[1]
      log(redact(line))
    })

    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      if (!started) {
        if (tooOld) reject(new Error(TOO_OLD))
        else if (unknownFlag) reject(new UnsupportedFlag(unknownFlag))
        else reject(new Error(redact(lastError) || `deplens exited with code ${code} before it was ready.`))
      } else if (!stopping) onExit(code)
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

export interface CompatibleOptions extends StartOptions {
  /** Flags, each followed by its value, that an older deplens may not know. */
  optional: string[][]
  /** Called for each flag left out because deplens does not know it. */
  onDropped: (flag: string) => void
}

export interface CompatibleServer extends RunningServer {
  /** Whether deplens runs with this optional flag; final once ready resolves. */
  has: (flag: string) => boolean
}

/**
 * Starts deplens, and starts it again without each optional flag it does not
 * know. `ready` covers every attempt, so all callers can wait for it.
 */
export function startCompatible({ args, optional, onDropped, ...options }: CompatibleOptions): CompatibleServer {
  let flags = optional
  let stopped = false
  const launch = () => startServer({ ...options, args: [...args, ...flags.flat()] })
  let server = launch()
  const has = (flag: string) => flags.some(([name]) => name === flag)

  const connect = async () => {
    for (;;) {
      try {
        return await server.ready
      } catch (error) {
        if (stopped || !(error instanceof UnsupportedFlag) || !has(error.flag)) throw error
        flags = flags.filter(([name]) => name !== error.flag)
        onDropped(error.flag)
        server = launch()
      }
    }
  }

  return {
    ready: connect(),
    has,
    stop: () => {
      stopped = true
      return server.stop()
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
