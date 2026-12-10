import * as vscode from 'vscode'
import { aiLaunch, checkBaseUrl, openKey, PROVIDERS, providerSpec, sealKey, secretKey, type AISettings, type Launch } from './ai.ts'

/** The AI settings of the editor; the keys are in its secret storage, never in settings. */
export class AIConfig {
  private readonly secrets: vscode.SecretStorage
  // Commands that are changing the settings; they restart deplens themselves.
  private editing = 0

  constructor(secrets: vscode.SecretStorage) {
    this.secrets = secrets
  }

  settings(): AISettings {
    const config = vscode.workspace.getConfiguration('deplens.ai')
    return {
      provider: config.get<string>('provider', ''),
      model: config.get<string>('model', ''),
      baseUrl: config.get<string>('baseUrl', ''),
    }
  }

  /** What deplens is started with. */
  async launch(): Promise<Launch> {
    const settings = this.settings()
    const provider = settings.provider.trim()
    const stored = provider ? await this.secrets.get(secretKey(provider)) : undefined
    const key = openKey(provider, stored, settings.baseUrl)
    const launch = aiLaunch(settings, key)
    if (stored && !key && !launch.warning) {
      launch.warning = 'The saved key is for another server. Run "deplens: Set AI API Key…" for this one.'
    }
    return launch
  }

  /** Fires once after the settings or the key deplens is started with change by hand or in another window. */
  onDidChange(listener: () => void): vscode.Disposable {
    let timer: NodeJS.Timeout | undefined
    // One change writes several settings.
    const changed = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (this.editing === 0) listener()
      }, 500)
    }
    return vscode.Disposable.from(
      { dispose: () => clearTimeout(timer) },
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('deplens.ai')) changed()
      }),
      this.secrets.onDidChange((event) => {
        if (event.key === secretKey(this.settings().provider)) changed()
      }),
    )
  }

  private async edit<T>(run: () => Promise<T>): Promise<T> {
    this.editing++
    try {
      return await run()
    } finally {
      this.editing--
    }
  }

  /** Walks through provider, model, server and key. Returns false when cancelled. */
  configure(): Promise<boolean> {
    return this.edit(() => this.walkThrough())
  }

  private async walkThrough(): Promise<boolean> {
    const current = this.settings()
    const picked = await vscode.window.showQuickPick(
      [
        {
          label: '$(settings) Use what deplens saved',
          description: current.provider ? '' : 'current',
          detail: 'Configured in the dashboard or with deplens auth',
          id: '',
        },
        ...PROVIDERS.map((p) => ({
          label: p.label,
          description: p.id === current.provider ? 'current' : '',
          detail: p.keyEnv ? 'Takes an API key, kept in the editor\'s secret storage' : undefined,
          id: p.id,
        })),
      ],
      { title: 'deplens: AI provider', placeHolder: 'Which AI provider should summarize upgrades?' },
    )
    if (!picked) return false
    const config = vscode.workspace.getConfiguration('deplens.ai')
    const global = vscode.ConfigurationTarget.Global
    const spec = providerSpec(picked.id)
    if (!spec) {
      await config.update('provider', undefined, global)
      return true
    }

    const model = await vscode.window.showInputBox({
      title: `deplens: ${spec.label} model`,
      prompt: 'Leave empty for the provider\'s default model.',
      value: spec.id === current.provider ? current.model : '',
    })
    if (model === undefined) return false

    let baseUrl: string | undefined = ''
    if (spec.customUrl) {
      baseUrl = await vscode.window.showInputBox({
        title: `deplens: ${spec.label} server`,
        prompt: spec.id === 'ollama' ? 'Leave empty for http://127.0.0.1:11434/v1.' : 'The address of the OpenAI-compatible API, such as https://llm.example.com/v1.',
        value: spec.id === current.provider ? current.baseUrl : '',
        validateInput: (value) =>
          spec.keyEnv && !value.trim() ? 'Enter the address of the server.' : checkBaseUrl(value, spec.id),
      })
      if (baseUrl === undefined) return false
    }

    await config.update('provider', spec.id, global)
    await config.update('model', model.trim() || undefined, global)
    await config.update('baseUrl', baseUrl.trim() || undefined, global)

    const stored = await this.secrets.get(secretKey(spec.id))
    // A key of another server does not count: ask for the one of this server.
    if (spec.keyEnv && !openKey(spec.id, stored, baseUrl)) await this.setKey(spec.id)
    if (spec.browserLogin) {
      void vscode.window.showInformationMessage(
        `Sign in to ${spec.label.replace(/ \(.*/, '')} from AI settings in the deplens dashboard.`,
      )
    }
    return true
  }

  /** Asks for the key of provider, or of the configured one. */
  setKey(provider?: string): Promise<boolean> {
    return this.edit(() => this.askKey(provider))
  }

  private async askKey(provider?: string): Promise<boolean> {
    const id = provider ?? (await this.pickKeyProvider('Set the API key of which provider?'))
    const spec = id ? providerSpec(id) : undefined
    if (!spec?.keyEnv) return false
    const current = this.settings()
    // The server in the settings is that of the configured provider.
    const baseUrl = current.provider === spec.id ? current.baseUrl : ''
    if (sealKey(spec.id, '', baseUrl) === undefined) {
      void vscode.window.showWarningMessage(
        `deplens: run "Configure AI Provider…" to give the server of ${spec.label} first; its key is saved for that server.`,
      )
      return false
    }
    const key = await vscode.window.showInputBox({
      title: `deplens: ${spec.label} API key`,
      prompt: `Kept in the editor's secret storage and given to deplens as ${spec.keyEnv}.${spec.keyUrl ? ` Create one at ${spec.keyUrl}` : ''}`,
      password: true,
      ignoreFocusOut: true,
      validateInput: (value) => (/\s/.test(value.trim()) ? 'A key has no spaces.' : undefined),
    })
    if (!key?.trim()) return false
    const sealed = sealKey(spec.id, key.trim(), baseUrl)
    if (sealed === undefined) return false
    await this.secrets.store(secretKey(spec.id), sealed)
    void vscode.window.showInformationMessage(`deplens: the ${spec.label} key is saved.`)
    return true
  }

  async clearKey(): Promise<void> {
    const id = await this.pickKeyProvider('Remove the API key of which provider?')
    if (!id) return
    await this.secrets.delete(secretKey(id))
    void vscode.window.showInformationMessage(`deplens: the ${providerSpec(id)?.label ?? id} key is removed from the editor.`)
  }

  private async pickKeyProvider(placeHolder: string): Promise<string | undefined> {
    const current = this.settings().provider
    const items = PROVIDERS.filter((p) => p.keyEnv).map((p) => ({
      label: p.label,
      description: p.id === current ? 'current' : '',
      id: p.id,
    }))
    items.sort((a, b) => Number(b.id === current) - Number(a.id === current))
    return (await vscode.window.showQuickPick(items, { title: 'deplens: AI key', placeHolder }))?.id
  }
}
