import assert from 'node:assert/strict'
import { test } from 'node:test'
import { aiLaunch, checkBaseUrl, PROVIDERS, providerSpec, secretKey } from './ai.ts'

const none = { provider: '', model: '', baseUrl: '' }

test('leaves deplens to its own settings when no provider is chosen', () => {
  assert.deepEqual(aiLaunch(none, 'k'), { args: [], env: {} })
  assert.deepEqual(aiLaunch({ ...none, provider: 'nope' }, 'k'), { args: [], env: {} })
})

test('passes the provider and model as flags and the key in its own variable', () => {
  assert.deepEqual(aiLaunch({ provider: 'anthropic', model: ' claude-opus-5-5 ', baseUrl: 'https://ignored' }, 'sk-1'), {
    args: ['-provider', 'anthropic', '-model', 'claude-opus-5-5'],
    env: { ANTHROPIC_API_KEY: 'sk-1' },
  })
  assert.deepEqual(aiLaunch({ provider: 'gemini', model: '', baseUrl: '' }, undefined), {
    args: ['-provider', 'gemini'],
    env: {},
  })
})

test('sends a server address only to providers that take one', () => {
  assert.deepEqual(aiLaunch({ provider: 'compatible', model: 'm', baseUrl: 'https://llm.example.com/v1' }, 'k'), {
    args: ['-provider', 'compatible', '-model', 'm'],
    env: { DEPLENS_AI_BASE_URL: 'https://llm.example.com/v1', DEPLENS_AI_API_KEY: 'k' },
  })
  assert.deepEqual(aiLaunch({ provider: 'ollama', model: '', baseUrl: '' }, 'k'), { args: ['-provider', 'ollama'], env: {} })
})

test('keeps keys apart per provider', () => {
  assert.notEqual(secretKey('openai'), secretKey('anthropic'))
  for (const p of PROVIDERS) assert.equal(providerSpec(p.id), p)
  assert.equal(providerSpec('chatgpt')?.keyEnv, undefined)
})

test('accepts only plain web addresses for a server', () => {
  assert.equal(checkBaseUrl(''), undefined)
  assert.equal(checkBaseUrl('https://llm.example.com/v1'), undefined)
  assert.equal(checkBaseUrl('http://127.0.0.1:11434/v1'), undefined)
  assert.ok(checkBaseUrl('file:///etc'))
  assert.ok(checkBaseUrl('https://user:pass@llm.example.com'))
  assert.ok(checkBaseUrl('not a url'))
})
