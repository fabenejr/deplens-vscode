// The AI provider chosen in the editor's settings, turned into what deplens
// reads: -provider and -model flags, and environment variables that win over
// what deplens saved (deplens ADR-0018). Without the editor API so it can be tested.

export interface AIProviderSpec {
  id: string
  label: string
  /** The variable deplens reads the key from; none when the provider takes no key. */
  keyEnv?: string
  /** The provider talks to a server the user names. */
  customUrl?: boolean
  /** deplens signs in through the browser; set it up in the dashboard. */
  browserLogin?: boolean
  keyUrl?: string
}

export const PROVIDERS: readonly AIProviderSpec[] = [
  { id: 'anthropic', label: 'Anthropic Claude', keyEnv: 'ANTHROPIC_API_KEY', keyUrl: 'https://platform.claude.com/settings/keys' },
  { id: 'openai', label: 'OpenAI', keyEnv: 'OPENAI_API_KEY', keyUrl: 'https://platform.openai.com/api-keys' },
  { id: 'gemini', label: 'Google Gemini', keyEnv: 'GEMINI_API_KEY', keyUrl: 'https://aistudio.google.com/apikey' },
  { id: 'openrouter', label: 'OpenRouter', keyEnv: 'OPENROUTER_API_KEY', keyUrl: 'https://openrouter.ai/keys' },
  { id: 'ollama', label: 'Ollama (local models, no key)', customUrl: true },
  { id: 'compatible', label: 'Other OpenAI-compatible server', keyEnv: 'DEPLENS_AI_API_KEY', customUrl: true },
  { id: 'chatgpt', label: 'ChatGPT plan (browser sign-in in the dashboard)', browserLogin: true },
]

export function providerSpec(id: string): AIProviderSpec | undefined {
  return PROVIDERS.find((p) => p.id === id)
}

export interface AISettings {
  /** Empty: use what deplens saved. */
  provider: string
  model: string
  baseUrl: string
}

export interface Launch {
  args: string[]
  env: Record<string, string>
  /** What the settings lack, so something was left out. */
  warning?: string
}

/** The flags and variables that make deplens use settings, with key when there is one. */
export function aiLaunch(settings: AISettings, key: string | undefined): Launch {
  const spec = providerSpec(settings.provider.trim())
  if (!spec) return { args: [], env: {} }
  const args = ['-provider', spec.id]
  const model = settings.model.trim()
  if (model) args.push('-model', model)
  const env: Record<string, string> = {}
  if (spec.customUrl) {
    const baseUrl = settings.baseUrl.trim()
    // Without a server of its own, deplens would send the key to the one it saved.
    const problem = baseUrl
      ? checkBaseUrl(baseUrl, spec.id)
      : spec.keyEnv
        ? 'Set deplens.ai.baseUrl to the address of your server.'
        : undefined
    if (problem) return { args, env, warning: `The key and server of the editor settings are not used. ${problem}` }
    if (baseUrl) env['DEPLENS_AI_BASE_URL'] = baseUrl
  }
  if (spec.keyEnv && key) env[spec.keyEnv] = key
  return { args, env }
}

/** Whether deplens started with a would run the same with b. */
export function sameLaunch(a: Launch, b: Launch): boolean {
  return JSON.stringify([a.args, a.env]) === JSON.stringify([b.args, b.env])
}

/** Where the key of provider is kept in the editor's secret storage. */
export function secretKey(provider: string): string {
  return `deplens.ai.key.${provider}`
}

/** The server a key belongs to, in one spelling; empty for an address that cannot be used. */
function server(provider: string, baseUrl: string): string {
  const value = baseUrl.trim()
  if (!value || checkBaseUrl(value, provider)) return ''
  return new URL(value).href.replace(/\/+$/, '')
}

/**
 * What to store for a key. The key of a server the user names is stored with
 * its address, so it is never given to another one. Undefined: no usable address.
 */
export function sealKey(provider: string, key: string, baseUrl: string): string | undefined {
  if (!providerSpec(provider)?.customUrl) return key
  const address = server(provider, baseUrl)
  return address ? JSON.stringify({ server: address, key }) : undefined
}

/** The stored key, when it may be sent to the server in the settings. */
export function openKey(provider: string, stored: string | undefined, baseUrl: string): string | undefined {
  if (!stored || !providerSpec(provider)?.customUrl) return stored
  try {
    const value = JSON.parse(stored) as { server?: unknown; key?: unknown } | null
    const address = server(provider, baseUrl)
    return address && value?.server === address && typeof value.key === 'string' ? value.key : undefined
  } catch {
    return undefined
  }
}

const LOOPBACK = /^(localhost|.+\.localhost|\[::1\]|127(\.\d{1,3}){3})$/

/** Says what is wrong with a server address of provider, or nothing. */
export function checkBaseUrl(value: string, provider = 'compatible'): string | undefined {
  if (!value.trim()) return undefined
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'Use an http or https address.'
    if (url.username || url.password) return 'Leave credentials out of the address; set the key instead.'
    // A provider that takes a key would send it unencrypted over the network.
    if (url.protocol === 'http:' && providerSpec(provider)?.keyEnv && !LOOPBACK.test(url.hostname)) {
      return 'Use https; http is accepted only for this machine.'
    }
    return undefined
  } catch {
    return 'This is not a valid address.'
  }
}
