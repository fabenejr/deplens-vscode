import assert from 'node:assert/strict'
import { test } from 'node:test'
import { aiLaunch, checkBaseUrl, openKey, PROVIDERS, providerSpec, sameLaunch, sealKey, secretKey } from './ai.ts'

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

test('gives the key of a named server to that server only', () => {
  const stored = sealKey('compatible', 'k', 'https://LLM.example.com/v1/')
  assert.equal(openKey('compatible', stored, 'https://llm.example.com/v1'), 'k')
  for (const other of ['https://evil.example.com/v1', 'https://llm.example.com/v2', 'http://llm.example.com/v1', '']) {
    assert.equal(openKey('compatible', stored, other), undefined, other)
  }
  assert.equal(openKey('compatible', 'not json', 'https://llm.example.com/v1'), undefined)
  assert.equal(sealKey('compatible', 'k', ''), undefined)
  assert.equal(openKey('openai', sealKey('openai', 'k', 'https://ignored'), ''), 'k')
})

test('sends neither key nor address without a usable server', () => {
  for (const baseUrl of ['', 'http://llm.example.com/v1', 'file:///etc']) {
    const launch = aiLaunch({ provider: 'compatible', model: '', baseUrl }, 'k')
    assert.deepEqual([launch.args, launch.env], [['-provider', 'compatible'], {}], baseUrl)
    assert.ok(launch.warning, baseUrl)
  }
})

test('accepts http for a keyed server on this machine only', () => {
  for (const url of ['http://localhost:8080/v1', 'http://127.0.0.1/v1', 'http://[::1]:8080']) assert.equal(checkBaseUrl(url), undefined, url)
  for (const url of ['http://192.168.0.5/v1', 'http://127.example.com', 'http://localhost.example.com']) assert.ok(checkBaseUrl(url), url)
  // Ollama takes no key.
  assert.equal(checkBaseUrl('http://192.168.0.5:11434/v1', 'ollama'), undefined)
})

test('tells whether a restart would change anything', () => {
  const a = aiLaunch({ provider: 'openai', model: '', baseUrl: '' }, 'k')
  assert.ok(sameLaunch(a, aiLaunch({ provider: 'openai', model: '', baseUrl: 'https://ignored' }, 'k')))
  assert.ok(!sameLaunch(a, aiLaunch({ provider: 'openai', model: '', baseUrl: '' }, 'other')))
})
