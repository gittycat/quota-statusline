import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

const strip = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '')
const NOW = Date.parse('2026-11-28T12:00:00Z')
const at = (hours: number) => new Date(NOW + hours * 3_600_000).toISOString()

const STATUS = {
  plugin: 'quota-statusline',
  surface: 'terminal',
  component: 'StatusLine',
  requestId: 'status',
  props: { text: null, isManaged: false, isWorking: false, maxRows: 1, columns: 160 },
} as const

// Nothing sits beneath the plugin: these hooks stand for the engine, here a
// session that has had no API response yet (rateLimits empty).
const engine = (on: On, store: Record<string, unknown>) => {
  const clock = mock.clock(on, { now: NOW })
  mock.store(on, store)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.identity', () => ({ value: { kind: 'claude.ai', accountId: 'acct-1', isVerified: false } }))
  on('session.usage', () => ({
    value: { startedAt: NOW, context: { window: 200_000 }, rateLimits: [] },
  }))
  on('session.cwd', () => ({ value: '/Users/me/dev/project' }))
  on('session.model', () => ({ value: 'Opus 5.5' }))
  on('settings.read', () => ({ value: {} }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  // Draws the status line's text as the terminal would, so the test can read it.
  on('ui.render', { component: 'StatusLine' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{strip(e.props.text ?? '')}</Text>
  })
  on('process.run', () => ({
    value: { exitCode: 128, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  return clock
}

const statusText = async ($: Engine) => {
  const ui = await $.ui.mount(STATUS)
  const found = await ui.find({ type: 'Text', text: /Opus/ })
  await ui.unmount()
  return strip(found?.text ?? '')
}

test('a new session shows the cached quota before its first API response', async ($, on) => {
  const clock = engine(on, {
    'quota:acct-1': {
      five_hour: { percentUsed: 40, resetsAt: at(2) },
      seven_day: { percentUsed: 20, resetsAt: at(24 * 3 + 11) },
    },
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()

  expect(await statusText($)).toContain('5h 40% 2:00h | 7d 20% 3:11d')
})

test('a cached window that has since reset shows 0%', async ($, on) => {
  const clock = engine(on, {
    'quota:acct-1': { five_hour: { percentUsed: 95, resetsAt: at(-3) } },
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()

  expect(await statusText($)).toContain('5h 0%')
})

test('stale live figures never replace newer cached ones; a new window does', async ($, on) => {
  const clock = engine(on, {
    'quota:acct-1': { five_hour: { percentUsed: 40, resetsAt: at(2) } },
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.settle()

  const measure = (percentUsed: number, resetsAt: string) =>
    $.session.measure({
      context: { window: 200_000 },
      rateLimits: [{ kind: 'five_hour', percentUsed, resetsAt }],
      changed: ['rateLimits'],
    })

  await measure(10, at(2))
  await clock.settle()
  expect(await statusText($)).toContain('5h 40%')

  await measure(3, at(5))
  await clock.settle()
  expect(await statusText($)).toContain('5h 3% 5:00h')
})
