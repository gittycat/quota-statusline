import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { Info, Quota } from '../types'
import { asQuota, formatLine, mergeQuota, sameQuota, toQuota } from './format'

const quotaAtom = atom({ plugin: 'quota-statusline', key: 'quota' } as const, {})
const infoAtom = atom({ plugin: 'quota-statusline', key: 'info' } as const, {})
const minuteAtom = atom({ plugin: 'quota-statusline', key: 'minute' } as const, 0)

type $ = EngineInterface

const quiet = (p: Promise<unknown>) => {
  p.catch(() => {})
}

// One cache per account: rate limits belong to the account, and several config
// folders can share one machine.
const storeKey = async ($: $): Promise<string> => {
  try {
    const { accountId } = await $.session.identity()
    return `quota:${accountId ?? 'default'}`
  } catch {
    return 'quota:default'
  }
}

// Merge what this session just saw with what the cache holds (written by any
// session on this account) and with what this session already shows.
const saveQuota = async ($: $, seen: Quota) => {
  const key = await storeKey($)
  const stored = asQuota(await $.store.get(key))
  const merged = mergeQuota(mergeQuota(stored, await read($, quotaAtom)), seen)
  if (!sameQuota(merged, stored)) await $.store.set(key, merged)
  await update($, quotaAtom, cur => (sameQuota(cur, merged) ? cur : merged))
}

const patchInfo = ($: $, patch: Info) =>
  update($, infoAtom, cur => {
    const next = { ...cur, ...patch }
    return JSON.stringify(next) === JSON.stringify(cur) ? cur : next
  })

const gitInfo = async ($: $, cwd: string): Promise<Info> => {
  const git = (...args: string[]) =>
    $.process.run(['git', '--no-optional-locks', '-C', cwd, ...args], { timeoutMs: 3000 })
  try {
    const b = await git('branch', '--show-current')
    const branch = b.exitCode === 0 ? b.stdout.trim() : ''
    if (!branch) return { branch: undefined, gitMarks: undefined }
    const s = await git('status', '--porcelain')
    const lines = s.exitCode === 0 ? s.stdout.split('\n') : []
    const marks =
      (lines.some(l => /^.M/.test(l)) ? '!' : '') + (lines.some(l => l.startsWith('??')) ? '?' : '')
    return { branch, gitMarks: marks || undefined }
  } catch {
    return { branch: undefined, gitMarks: undefined }
  }
}

const asText = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)

const refreshPlace = async ($: $) => {
  const cwd = await $.session.cwd()
  const [model, git] = await Promise.all([$.session.model(), gitInfo($, cwd)])
  await patchInfo($, { cwd, model, ...git })
}

const refreshUsage = async ($: $) => {
  const usage = await $.session.usage()
  await patchInfo($, { tokens: usage.context.tokens, percent: usage.context.percent })
  // Before the first API response rateLimits is empty: the cache fills the gap.
  await saveQuota($, toQuota(usage.rateLimits))
}

// Effort and style are refined by the first turn; settings are the best guess before it.
const refreshSettings = async ($: $) => {
  const [effort, style] = await Promise.all([
    $.settings.read({ key: 'effortLevel' }),
    $.settings.read({ key: 'outputStyle' }),
  ])
  const cur = await read($, infoAtom)
  await patchInfo($, {
    effort: cur.effort ?? asText(effort),
    style: cur.style ?? asText(style) ?? 'default',
  })
}

// Each part on its own, so one failing never keeps the others off the line.
const refreshAll = ($: $) =>
  Promise.allSettled([refreshUsage($), refreshSettings($), refreshPlace($)])

export const register: Register = on => {
  let timer: Timer | undefined

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    quiet(refreshAll($))
    timer?.cancel()
    // Countdowns age and windows roll over with nothing else happening.
    timer = $.clock.every(60_000, () => quiet(update($, minuteAtom, n => n + 1)))
    return result
  })

  on('session.measure', async ($, e, next) => {
    quiet(patchInfo($, { tokens: e.context.tokens, percent: e.context.percent }))
    if (e.rateLimits.length > 0) quiet(saveQuota($, toQuota(e.rateLimits)))
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    if (!e.agentId) {
      quiet(patchInfo($, { effort: typeof e.effort === 'string' ? e.effort : undefined }))
    }
    return yield* next(e)
  })

  on('prompt.compose', async ($, e, next) => {
    quiet(patchInfo($, { style: e.outputStyle?.name ?? 'default' }))
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    quiet(refreshPlace($))
    return next(e)
  })

  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const [info, quota] = await Promise.all([
      read($, infoAtom),
      read($, quotaAtom),
      read($, minuteAtom),
    ])
    const text = formatLine(info, quota, await $.clock.now())
    return next({ ...e, props: { ...e.props, text } })
  })
}
