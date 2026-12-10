import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dashboardUrl, escapeHtml, externalLink, framePage, OPEN_EXTERNAL, stoppedPage } from './dashboard-html.ts'

const token = 'ab'.repeat(32)

test('puts the token in the fragment and the package in the query', () => {
  assert.equal(dashboardUrl('http://127.0.0.1:4317/', token), `http://127.0.0.1:4317/#token=${token}`)
  assert.equal(dashboardUrl('http://127.0.0.1:4317', token, '@scope/a b'), `http://127.0.0.1:4317/?package=%40scope%2Fa+b#token=${token}`)
})

test('opens only web links the dashboard asks for', () => {
  assert.equal(externalLink({ type: OPEN_EXTERNAL, url: 'https://github.com/a/b' }), 'https://github.com/a/b')
  assert.equal(externalLink({ type: OPEN_EXTERNAL, url: 'http://example.com/x?a=1' }), 'http://example.com/x?a=1')
  for (const url of ['file:///etc/passwd', 'command:workbench.action.terminal.new', 'javascript:alert(1)', 'vscode://x', 'not a url', 42]) {
    assert.equal(externalLink({ type: OPEN_EXTERNAL, url }), undefined, String(url))
  }
  assert.equal(externalLink({ type: 'other', url: 'https://github.com' }), undefined)
  assert.equal(externalLink(null), undefined)
  assert.equal(externalLink('https://github.com'), undefined)
})

test('frames only the server and listens only to it', () => {
  const page = framePage(dashboardUrl('http://127.0.0.1:4317', token, 'a"b'), 'n0nce')
  assert.match(page, /frame-src http:\/\/127\.0\.0\.1:4317;/)
  assert.match(page, /default-src 'none'/)
  assert.match(page, /script-src 'nonce-n0nce'/)
  assert.match(page, /event\.origin !== "http:\/\/127\.0\.0\.1:4317"/)
  assert.ok(!page.includes('a"b'), 'the address is escaped')
})

test('escapes text and offers to start when stopped', () => {
  assert.equal(escapeHtml(`<a href="x">'&`), '&#60;a href=&#34;x&#34;&#62;&#39;&#38;')
  const page = stoppedPage('n', '<b>stopped</b>')
  assert.match(page, /&#60;b&#62;stopped/)
  assert.match(page, /deplens\.start/)
  assert.doesNotMatch(page, /frame-src/)
})
