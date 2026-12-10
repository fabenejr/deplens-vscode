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
}

/** The flags and variables that make deplens use settings, with key when there is one. */
export function aiLaunch(settings: AISettings, key: string | undefined): Launch {
  const spec = providerSpec(settings.provider.trim())
  if (!spec) return { args: [], env: {} }
  const args = ['-provider', spec.id]
  const model = settings.model.trim()
  if (model) args.push('-model', model)
  const env: Record<string, string> = {}
  const baseUrl = settings.baseUrl.trim()
  if (spec.customUrl && baseUrl) env['DEPLENS_AI_BASE_URL'] = baseUrl
  if (spec.keyEnv && key) env[spec.keyEnv] = key
  return { args, env }
}

/** Where the key of provider is kept in the editor's secret storage. */
export function secretKey(provider: string): string {
  return `deplens.ai.key.${provider}`
}

/** Says what is wrong with a server address, or nothing. */
export function checkBaseUrl(value: string): string | undefined {
  if (!value.trim()) return undefined
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'Use an http or https address.'
    if (url.username || url.password) return 'Leave credentials out of the address; set the key instead.'
    return undefined
  } catch {
    return 'This is not a valid address.'
  }
}
