/** One rate-limit window as last seen: percent used and when it resets (ISO 8601). */
export type QuotaWindow = { percentUsed: number; resetsAt?: string }

/** Rate-limit windows by kind (`five_hour`, `seven_day`). */
export type Quota = Record<string, QuotaWindow>

/** Everything the status line shows besides the quota. */
export type Info = {
  cwd?: string
  branch?: string
  gitMarks?: string
  model?: string
  effort?: string
  style?: string
  tokens?: number
  percent?: number
}

declare module 'claude-code' {
  interface PluginState {
    'quota-statusline': { quota: Quota; info: Info; minute: number }
  }
}
