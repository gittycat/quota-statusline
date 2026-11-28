import { expect, test } from 'claude-code/testing'

import { formatLine, mergeQuota, timeLeft, usedDisplay } from '../hooks/format'

const strip = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '')
const NOW = Date.parse('2026-11-28T12:00:00Z')
const at = (hours: number) => new Date(NOW + hours * 3_600_000).toISOString()

test('a later reset wins; with the same reset the higher percent wins', async () => {
  const old = { five_hour: { percentUsed: 90, resetsAt: at(-1) } }
  const fresh = { five_hour: { percentUsed: 3, resetsAt: at(4) } }
  expect(mergeQuota(old, fresh).five_hour?.percentUsed).toBe(3)

  const stale = { seven_day: { percentUsed: 10, resetsAt: at(50) } }
  const ahead = { seven_day: { percentUsed: 20, resetsAt: at(50) } }
  expect(mergeQuota(ahead, stale).seven_day?.percentUsed).toBe(20)
  expect(mergeQuota(stale, ahead).seven_day?.percentUsed).toBe(20)
})

test('windows missing on one side are kept from the other', async () => {
  const merged = mergeQuota({ five_hour: { percentUsed: 5 } }, { seven_day: { percentUsed: 7 } })
  expect(Object.keys(merged)).toEqual(['five_hour', 'seven_day'])
})

test('countdown and percent formats', async () => {
  expect(timeLeft(NOW + (3 * 1440 + 17 * 60) * 60_000, NOW)).toBe('3:17d')
  expect(timeLeft(NOW + (60 + 48) * 60_000, NOW)).toBe('1:48h')
  expect(timeLeft(NOW + 45 * 60_000 + 30_000, NOW)).toBe('45m')
  expect(timeLeft(NOW - 1000, NOW)).toBe('')
  expect(usedDisplay(0)).toBe(0)
  expect(usedDisplay(0.2)).toBe(1)
  expect(usedDisplay(99.9)).toBe(99)
  expect(usedDisplay(120)).toBe(100)
})

test('the full line', async () => {
  const line = formatLine(
    {
      cwd: '/Users/me/dev/project',
      branch: 'main',
      gitMarks: '!?',
      model: 'Opus 5.5',
      effort: 'high',
      tokens: 42_400,
      percent: 21.4,
      style: 'default',
    },
    {
      five_hour: { percentUsed: 40.5, resetsAt: at(2) },
      seven_day: { percentUsed: 75, resetsAt: at(24 * 3 + 11) },
    },
    NOW,
  )
  expect(strip(line)).toBe(
    '…/dev/project main !? | Opus 5.5 high | 42K / 21% | 5h 40% 2:00h | 7d 75% 3:11d | default  ',
  )
})

test('a window whose reset has passed shows 0% with no countdown', async () => {
  const line = formatLine({}, { five_hour: { percentUsed: 90, resetsAt: at(-0.1) } }, NOW)
  expect(strip(line)).toBe('5h 0%  ')
})

test('nothing known yet draws an empty line, not a stray separator', async () => {
  expect(strip(formatLine({ model: 'Opus' }, {}, NOW))).toBe('Opus  ')
  expect(strip(formatLine({}, {}, NOW))).toBe('  ')
})
