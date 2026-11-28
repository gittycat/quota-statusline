import type { SessionRateLimit } from 'claude-code'

import type { Info, Quota, QuotaWindow } from '../types'

const RESET = '\x1b[0m'
const DIM = '\x1b[2;37m'
const BRIGHT = '\x1b[0;37m'
const BOLD_WHITE = '\x1b[1;37m'
const DIM_BLUE = '\x1b[3;34m'
const ORANGE_RED = '\x1b[38;5;202m'
const GREEN = '\x1b[38;5;71m'
const YELLOW = '\x1b[38;5;179m'
const SEP = `${DIM} | ${RESET}`

const WINDOWS: readonly (readonly [string, string])[] = [
  ['five_hour', '5h'],
  ['seven_day', '7d'],
]

export const toQuota = (limits: readonly SessionRateLimit[]): Quota => {
  const quota: Quota = {}
  for (const { kind, percentUsed, resetsAt } of limits) {
    quota[kind] = resetsAt ? { percentUsed, resetsAt } : { percentUsed }
  }
  return quota
}

/** Accepts only a well-formed Quota (the store is a file the person can edit). */
export const asQuota = (value: unknown): Quota => {
  const quota: Quota = {}
  if (typeof value !== 'object' || value === null) return quota
  for (const [kind, w] of Object.entries(value)) {
    if (typeof w !== 'object' || w === null) continue
    const { percentUsed, resetsAt } = w as Record<string, unknown>
    if (typeof percentUsed !== 'number') continue
    quota[kind] = typeof resetsAt === 'string' ? { percentUsed, resetsAt } : { percentUsed }
  }
  return quota
}

const resetMs = (w: QuotaWindow): number => (w.resetsAt ? Date.parse(w.resetsAt) || 0 : 0)

// A later reset means a newer window; within one window usage only grows.
const newer = (a: QuotaWindow | undefined, b: QuotaWindow | undefined) => {
  if (!a) return b
  if (!b) return a
  const ra = resetMs(a)
  const rb = resetMs(b)
  if (ra !== rb) return ra > rb ? a : b
  return a.percentUsed >= b.percentUsed ? a : b
}

export const mergeQuota = (a: Quota, b: Quota): Quota => {
  const merged: Quota = {}
  for (const kind of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    const w = newer(a[kind], b[kind])
    if (w) merged[kind] = w
  }
  return merged
}

export const sameQuota = (a: Quota, b: Quota): boolean =>
  JSON.stringify(mergeQuota(a, {})) === JSON.stringify(mergeQuota(b, {}))

/** 3:17d, 1:48h or 45m until the reset; empty once it has passed. */
export const timeLeft = (resetsAtMs: number, nowMs: number): string => {
  const secs = Math.floor((resetsAtMs - nowMs) / 1000)
  if (secs <= 0) return ''
  const mins = Math.floor(secs / 60)
  const days = Math.floor(mins / 1440)
  const hrs = Math.floor((mins % 1440) / 60)
  const pad = (n: number) => String(n).padStart(2, '0')
  if (days > 0) return `${days}:${pad(hrs)}d`
  if (hrs > 0) return `${hrs}:${pad(mins % 60)}h`
  return `${mins}m`
}

/** Rounded down so any budget left shows below 100%; never 0% while some is used. */
export const usedDisplay = (used: number): number => {
  if (used <= 0) return 0
  if (used >= 100) return 100
  return Math.max(1, Math.floor(used))
}

const windowText = (label: string, w: QuotaWindow, nowMs: number): string => {
  const reset = resetMs(w)
  // A window whose reset has passed has rolled over: 0%, no countdown.
  const isOver = reset > 0 && reset <= nowMs
  const used = isOver ? 0 : usedDisplay(w.percentUsed)
  const color = used >= 90 ? ORANGE_RED : used >= 70 ? YELLOW : GREEN
  const left = isOver || !reset ? '' : timeLeft(reset, nowMs)
  return `${color}${label} ${used}%${RESET}` + (left ? ` ${BRIGHT}${left}${RESET}` : '')
}

const shortPath = (cwd: string): string => {
  const parts = cwd.split('/')
  const n = parts.length
  return n > 3 ? `…/${parts[n - 2]}/${parts[n - 1]}` : cwd
}

export const formatLine = (info: Info, quota: Quota, nowMs: number): string => {
  let out = ''
  if (info.cwd) out += `${DIM_BLUE}${shortPath(info.cwd)}${RESET}`
  if (info.branch) {
    out += `${GREEN} ${info.branch}${info.gitMarks ? ` ${info.gitMarks}` : ''}${RESET}`
  }

  const model = [info.model, info.effort].filter(Boolean).join(' ')
  if (model) out += `${SEP}${BOLD_WHITE}${model}${RESET}`

  const tokens = info.tokens ?? 0
  if (tokens > 0 || info.percent !== undefined) {
    const color = tokens > 200_000 ? ORANGE_RED : DIM
    const k = Math.round(tokens / 1000)
    const pct = info.percent !== undefined ? ` / ${Math.round(info.percent)}%` : ''
    out += `${SEP}${color}${k}K${pct}${RESET}`
  }

  for (const [kind, label] of WINDOWS) {
    const w = quota[kind]
    if (w) out += `${SEP}${windowText(label, w, nowMs)}`
  }

  if (info.style) out += `${SEP}${DIM_BLUE}${info.style}${RESET}`
  return out.startsWith(SEP) ? out.slice(SEP.length) + '  ' : out + '  '
}
