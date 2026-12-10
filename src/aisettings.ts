import * as vscode from 'vscode'
import { aiLaunch, checkBaseUrl, PROVIDERS, providerSpec, secretKey, type AISettings, type Launch } from './ai.ts'

/** The AI settings of the editor; the keys are in its secret storage, never in settings. */
export class AIConfig {
  private readonly secrets: vscode.SecretStorage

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
    const key = settings.provider ? await this.secrets.get(secretKey(settings.provider)) : undefined
    return aiLaunch(settings, key)
  }

  /** Fires when a setting or a key that deplens is started with changes. */
  onDidChange(listener: () => void): vscode.Disposable {
    return vscode.Disposable.from(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('deplens.ai')) listener()
      }),
      this.secrets.onDidChange((event) => {
        if (event.key === secretKey(this.settings().provider)) listener()
      }),
    )
  }

  /** Walks through provider, model, server and key. Returns false when cancelled. */
  async configure(): Promise<boolean> {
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
        validateInput: checkBaseUrl,
      })
      if (baseUrl === undefined) return false
    }

    await config.update('provider', spec.id, global)
    await config.update('model', model.trim() || undefined, global)
    await config.update('baseUrl', baseUrl.trim() || undefined, global)

    if (spec.keyEnv && !(await this.secrets.get(secretKey(spec.id)))) await this.setKey(spec.id)
    if (spec.browserLogin) {
      void vscode.window.showInformationMessage(
        `Sign in to ${spec.label.replace(/ \(.*/, '')} from AI settings in the deplens dashboard.`,
      )
    }
    return true
  }

  /** Asks for the key of provider, or of the configured one. */
  async setKey(provider?: string): Promise<boolean> {
    const id = provider ?? (await this.pickKeyProvider('Set the API key of which provider?'))
    const spec = id ? providerSpec(id) : undefined
    if (!spec?.keyEnv) return false
    const key = await vscode.window.showInputBox({
      title: `deplens: ${spec.label} API key`,
      prompt: `Kept in the editor's secret storage and given to deplens as ${spec.keyEnv}.${spec.keyUrl ? ` Create one at ${spec.keyUrl}` : ''}`,
      password: true,
      ignoreFocusOut: true,
      validateInput: (value) => (/\s/.test(value.trim()) ? 'A key has no spaces.' : undefined),
    })
    if (!key?.trim()) return false
    await this.secrets.store(secretKey(spec.id), key.trim())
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
