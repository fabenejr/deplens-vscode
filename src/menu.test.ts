import assert from 'node:assert/strict'
import { test } from 'node:test'
import { menuItems, statusText, statusTooltip, TOOLTIP_COMMANDS, type MenuState } from './menu.ts'

const base: MenuState = { server: 'running', noPlan: false, hasPlan: false, canApply: false, canExplain: false }
const commands = (state: Partial<MenuState>) => menuItems({ ...base, ...state }).map((i) => i.command)

test('offers Start only when stopped', () => {
  const stopped = commands({ server: 'stopped' })
  assert.equal(stopped[0], 'deplens.start')
  for (const hidden of ['deplens.stop', 'deplens.restart', 'deplens.refresh', 'deplens.planChange', 'deplens.openDashboard']) {
    assert.ok(!stopped.includes(hidden), hidden)
  }
  const running = commands({})
  assert.ok(!running.includes('deplens.start'))
  assert.ok(running.includes('deplens.stop') && running.includes('deplens.restart'))
  assert.ok(running.includes('deplens.refresh') && running.includes('deplens.planChange'))
})

test('hides planning where deplens cannot plan', () => {
  assert.ok(!commands({ noPlan: true }).includes('deplens.planChange'))
})

test('shows plan actions only while there is a plan', () => {
  assert.ok(!commands({}).includes('deplens.showPlanDiff'))
  const plan = commands({ hasPlan: true })
  assert.ok(plan.includes('deplens.showPlanDiff') && plan.includes('deplens.discardPlan'))
  assert.ok(!plan.includes('deplens.applyPlan') && !plan.includes('deplens.explainUpgrade'))
  const all = commands({ hasPlan: true, canApply: true, canExplain: true })
  assert.ok(all.includes('deplens.applyPlan') && all.includes('deplens.explainUpgrade'))
})

test('always offers output, settings and the walkthrough', () => {
  for (const server of ['stopped', 'starting', 'running'] as const) {
    const list = commands({ server })
    for (const c of ['deplens.showOutput', 'deplens.openSettings', 'deplens.openWalkthrough']) assert.ok(list.includes(c))
    assert.equal(new Set(list).size, list.length)
  }
})

test('every item has an icon, a label and a detail', () => {
  for (const item of menuItems({ ...base, hasPlan: true, canApply: true, canExplain: true })) {
    assert.ok(item.icon && item.label && item.detail, item.command)
  }
})

test('status text reflects state and warnings', () => {
  assert.equal(statusText('stopped', 3), '$(circle-slash) deplens')
  assert.equal(statusText('starting', 0), '$(sync~spin) deplens')
  assert.equal(statusText('running', 0), '$(package) deplens')
  assert.equal(statusText('running', 3), '$(warning) deplens 3')
})

test('tooltip lists counts and links only allowed commands', () => {
  const text = statusTooltip('running', [
    { title: 'Version drift', problems: 2, warnings: 2 },
    { title: 'Several versions', problems: 1, warnings: 0 },
    { title: 'Deprecated', problems: 0, warnings: 0 },
  ], 'my_app')
  assert.match(text, /Version drift: 2 \(2 warnings\)/)
  assert.match(text, /Several versions: 1$/m)
  assert.doesNotMatch(text, /Deprecated/)
  assert.match(text, /my\\_app/)
  for (const tooltip of [text, statusTooltip('stopped', []), statusTooltip('starting', [])]) {
    for (const [, id] of tooltip.matchAll(/command:([\w.]+)/g)) {
      assert.ok((TOOLTIP_COMMANDS as readonly string[]).includes(id!), id)
    }
  }
  assert.match(statusTooltip('running', []), /No problems found/)
})
