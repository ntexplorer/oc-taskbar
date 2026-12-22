// Pure data helpers for the usage statusline. Kept out of tui.tsx so the
// formatting / aggregation rules can be tested without a running host.
//
// Everything here is structural and defensive: the TUI host's generated client
// types are not available at runtime to plugins (only `effect` and
// `@opencode/plugin` are mapped), so callers pass plain objects and failures
// stay local to the displayed metric.

export type UsageTokens = {
  readonly input?: number
  readonly output?: number
  readonly reasoning?: number
  readonly cache?: { readonly read?: number; readonly write?: number }
}

export type ContextUsage = {
  readonly tokens: number
  readonly limit?: number
  readonly percent?: number
  readonly model?: string
}

export type DailyStats = {
  readonly tokens: number
  readonly cost: number
  readonly sessions: number
  readonly subagents: number
  readonly prompts: number
  readonly models: ReadonlyArray<{
    readonly provider: string
    readonly model: string
    readonly tokens: number
    readonly cost: number
  }>
}

export type GitStats = {
  readonly branch?: string
  readonly files: number
  readonly additions: number
  readonly deletions: number
}

export type QuotaLine = {
  readonly label: string
  readonly short: string
  readonly detail: string
  readonly percent?: number
  readonly low: boolean
  // Wallets carry an explicit 1 (warn) / 2 (danger) severity: unlike subscription
  // windows they have no percentage, so `quotaLevel` could not derive two levels.
  readonly severity?: 1 | 2
  readonly at: number
}

// `minimax` is the M Plan (subscription) channel; `minimaxPayg` is the
// pay-as-you-go wallet balance read through `account/query_balance`.
export type QuotaProvider = "deepseek" | "zhipu" | "minimax" | "minimaxPayg"

/**
 * Outcome of one provider's refresh.
 * - `ok`: lines are present.
 * - `none`: no key, or hidden through `OC_TASKBAR_HIDE`; nothing was requested.
 * - `gone`: the provider answered that there is no usable subscription (plan
 *   expired / cancelled) or rejected the key, so it must not be displayed.
 * - `error`: transient failure; the last good lines stay on screen.
 */
export type QuotaStatus = "ok" | "none" | "gone" | "error"

export type QuotaState = {
  readonly deepseek?: QuotaLine
  readonly zhipuFive?: QuotaLine
  readonly zhipuWeek?: QuotaLine
  readonly minimaxFive?: QuotaLine
  readonly minimaxWeek?: QuotaLine
  readonly minimaxBalance?: QuotaLine
  readonly at?: number
  readonly errors: ReadonlyArray<string>
  readonly status: Readonly<Record<QuotaProvider, QuotaStatus>>
}

export type ProviderKeys = {
  readonly deepseek?: string
  readonly zhipu?: string
  // M Plan endpoint key: plan credentials only (see readProviderKeys).
  readonly minimax?: string
  // Pay-as-you-go wallet key: the pay-as-you-go credential, else the plan one
  // (the wallet is account-wide), else MINIMAX_API_KEY.
  readonly minimaxPayg?: string
}

type FetchLike = (input: string, init?: any) => Promise<any>

/** A finite number or a numeric string; null, "", booleans and NaN are unusable. */
const numberOrUndefined = (value: unknown): number | undefined => {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined
  if (typeof value !== "string" || value.trim() === "") return undefined
  const n = Number(value)
  return Number.isFinite(n) ? n : undefined
}

const finite = (value: unknown): number => {
  const n = typeof value === "number" ? value : Number(value)
  return Number.isFinite(n) ? n : 0
}

export function tokensTotal(tokens: UsageTokens | undefined | null): number {
  if (!tokens) return 0
  return (
    finite(tokens.input) +
    finite(tokens.output) +
    finite(tokens.reasoning) +
    finite(tokens.cache?.read) +
    finite(tokens.cache?.write)
  )
}

export function formatTokens(value: number): string {
  const n = Math.max(0, finite(value))
  if (n < 1_000) return String(Math.round(n))
  if (n < 1_000_000) {
    const v = n / 1_000
    return `${v < 10 ? v.toFixed(1) : String(Math.round(v))}k`
  }
  const v = n / 1_000_000
  return `${v < 10 ? v.toFixed(2) : v.toFixed(1)}M`
}

export function formatCost(value: number): string {
  const n = Math.max(0, finite(value))
  if (n === 0) return "$0"
  if (n < 0.01) return `$${n.toFixed(4)}`
  if (n < 1) return `$${n.toFixed(3)}`
  if (n < 100) return `$${n.toFixed(2)}`
  return `$${Math.round(n)}`
}

export type CurrencyMode = "auto" | "CNY" | "USD"
export type Currency = "CNY" | "USD"

// Used when no live rate has arrived yet (or the network is unavailable). The
// UI marks CNY amounts with "≈" because both the rate and the catalog cost are
// estimates.
export const USD_CNY_FALLBACK = 7.2

export function currencyFor(lang: string, mode: CurrencyMode = "auto"): Currency {
  if (mode === "CNY" || mode === "USD") return mode
  return String(lang).toLowerCase().startsWith("zh") ? "CNY" : "USD"
}

// session.stats costs are provider-catalog USD. Chinese users read CNY far more
// easily, so the display layer converts with the latest USD/CNY rate.
export function formatMoney(usd: number, currency: Currency = "USD", rate = USD_CNY_FALLBACK): string {
  const n = Math.max(0, finite(usd))
  if (currency === "USD") return formatCost(n)
  const r = Number.isFinite(rate) && rate > 0 ? rate : USD_CNY_FALLBACK
  const cny = n * r
  if (cny === 0) return "≈¥0"
  if (cny < 0.01) return `≈¥${cny.toFixed(4)}`
  if (cny < 1) return `≈¥${cny.toFixed(3)}`
  if (cny < 100) return `≈¥${cny.toFixed(2)}`
  return `≈¥${Math.round(cny)}`
}

export function formatPercent(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return "—"
  return `${Math.round(value)}%`
}

export function startOfToday(now = Date.now()): number {
  const date = new Date(now)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

export function startOfMonth(now = Date.now()): number {
  const date = new Date(now)
  date.setDate(1)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

export function localTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  } catch {
    return "UTC"
  }
}

/** Mirrors the host's `lastAssistantWithUsage`: ignore messages before the last completed compaction and after a revert boundary. */
export function lastAssistantWithUsage(messages: readonly any[], boundary?: string): any | undefined {
  if (!Array.isArray(messages) || messages.length === 0) return undefined
  let end = messages.length
  if (boundary) {
    const index = messages.findIndex((message) => message?.id === boundary)
    if (index === -1) return undefined
    end = index
  }
  let compaction = -1
  for (let i = 0; i < end; i++) {
    if (messages[i]?.type === "compaction" && messages[i]?.status === "completed") compaction = i
  }
  for (let i = end - 1; i > compaction; i--) {
    const message = messages[i]
    if (message?.type === "assistant" && message.tokens !== undefined) return message
  }
  return undefined
}

export function contextUsage(
  messages: readonly any[],
  models: readonly any[] | undefined,
  boundary?: string,
): ContextUsage | undefined {
  const assistant = lastAssistantWithUsage(messages, boundary)
  if (!assistant) return undefined
  const tokens = tokensTotal(assistant.tokens)
  const ref = assistant.model
  const model = (models ?? []).find((candidate) => {
    if (!candidate || candidate.providerID !== ref?.providerID) return false
    return candidate.id === ref?.id || candidate.modelID === ref?.id || candidate.modelID === ref?.modelID
  })
  const limit = finite(model?.limit?.context) || undefined
  return {
    tokens,
    limit,
    percent: limit && limit > 0 ? Math.round((tokens / limit) * 100) : undefined,
    model: model?.name ?? ref?.modelID ?? ref?.id,
  }
}

export function dailyStats(raw: any): DailyStats {
  const models = Array.isArray(raw?.models)
    ? raw.models.map((entry: any) => ({
        provider: String(entry?.model?.providerID ?? "?"),
        model: String(entry?.model?.modelID ?? entry?.model?.id ?? "?"),
        tokens: tokensTotal(entry?.tokens),
        cost: finite(entry?.cost),
      }))
    : []
  return {
    tokens: tokensTotal(raw?.tokens),
    cost: finite(raw?.cost),
    sessions: finite(raw?.sessions),
    subagents: finite(raw?.subagents),
    prompts: finite(raw?.prompts),
    models,
  }
}

export function providerCost(stats: DailyStats | undefined, match: RegExp): number {
  if (!stats) return 0
  return stats.models.filter((model) => match.test(model.provider)).reduce((total, model) => total + model.cost, 0)
}

export function gitStats(files: readonly any[] | undefined, branch?: string): GitStats {
  const list = Array.isArray(files) ? files : []
  return {
    branch,
    files: list.length,
    additions: list.reduce((total, file) => total + finite(file?.additions), 0),
    deletions: list.reduce((total, file) => total + finite(file?.deletions), 0),
  }
}

/** Active key first, then a single un-flagged entry, then environment fallbacks. Values never leave this call. */
export async function readProviderKeys(client: any): Promise<ProviderKeys> {
  let entries: any[] = []
  try {
    const list = await client?.credential?.list?.()
    if (Array.isArray(list)) entries = list
  } catch {
    /* environment fallback below */
  }
  const value = (entry: any): string | undefined => {
    if (entry?.value?.type !== "key") return
    return typeof entry.value.key === "string" && entry.value.key !== "" ? entry.value.key : undefined
  }
  const fromEnv = (names: readonly string[]): string | undefined => {
    for (const name of names) {
      const candidate = process.env[name]
      if (candidate) return candidate
    }
    return undefined
  }
  const pick = (match: (id: string) => boolean, envs: readonly string[]): string | undefined => {
    const matches = entries.filter((entry) => match(String(entry?.integrationID ?? "").toLowerCase()))
    const preferred = matches.find((entry) => entry?.active === true) ?? (matches.length === 1 ? matches[0] : undefined)
    return value(preferred) ?? fromEnv(envs)
  }
  // MiniMax has two credentials in opencode: the M Plan subscription
  // (`minimax-cn-coding-plan`) and the pay-as-you-go wallet (`minimax-cn`).
  // - The plan channel only accepts a plan integration (plus an explicit
  //   MINIMAX_API_KEY override). It deliberately does NOT fall back to a
  //   pay-as-you-go key: that could read another account's subscription, and
  //   hiding the plan when no plan credential exists is the intended behavior.
  // - The wallet is account-wide (a plan key returns the same balance), so the
  //   pay-as-you-go credential wins, else the plan one, else the env var.
  // Entries without a usable key never shadow one that has it. The type check
  // stays strict on purpose: an OAuth token must not be sent as a bearer key.
  const minimaxPlan = /coding-plan|token-plan/
  const minimaxEntries = entries.filter(
    (entry) => String(entry?.integrationID ?? "").toLowerCase().includes("minimax") && value(entry) !== undefined,
  )
  const minimaxId = (entry: any) => String(entry?.integrationID ?? "").toLowerCase()
  const planEntry = minimaxEntries.find((entry) => minimaxPlan.test(minimaxId(entry)))
  const paygEntries = minimaxEntries.filter((entry) => !minimaxPlan.test(minimaxId(entry)))
  const paygEntry = paygEntries.find((entry) => entry?.active === true) ?? (paygEntries.length === 1 ? paygEntries[0] : undefined)
  return {
    deepseek: pick((id) => id.includes("deepseek"), ["DEEPSEEK_API_KEY"]),
    zhipu: pick(
      (id) => /zhipu|zai|bigmodel/.test(id),
      ["ZAI_API_KEY", "BIGMODEL_API_KEY", "ZHIPU_API_KEY", "ZHIPUAI_API_KEY", "GLM_API_KEY"],
    ),
    minimax: value(planEntry) ?? fromEnv(["MINIMAX_API_KEY"]),
    // The wallet prefers the pay-as-you-go credential and only falls back to
    // the plan credential (same account, verified) or the env key. If that
    // fallback key is rejected on api.minimax.cn the wallet hides like any
    // other rejected key; a transient failure keeps the last good balance.
    minimaxPayg: value(paygEntry) ?? value(planEntry) ?? fromEnv(["MINIMAX_API_KEY"]),
  }
}

/**
 * A failure that means "no usable subscription / key rejected" rather than
 * "try again later". `fetchQuota` turns it into the `gone` status, which hides
 * the provider instead of keeping the last good lines.
 */
type QuotaFailure = Error & { readonly gone?: boolean }
const gone = (message: string): QuotaFailure => Object.assign(new Error(message), { gone: true })

async function getJson(url: string, key: string, fetchImpl: FetchLike, extraHeaders?: Record<string, string>): Promise<any> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8_000)
  try {
    const response = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json", ...extraHeaders },
      signal: controller.signal,
    })
    if (!response?.ok) {
      const status = response?.status
      // 401 / 403 mean the key itself is no longer accepted: nothing to show.
      if (status === 401 || status === 403) throw gone(`HTTP ${status} (key rejected)`)
      throw new Error(`HTTP ${status ?? "?"}`)
    }
    return await response.json()
  } finally {
    clearTimeout(timer)
  }
}

const resetText = (value: unknown, withDate: boolean): string => {
  const ms = finite(value)
  if (!ms) return "—"
  const date = new Date(ms)
  const options: Intl.DateTimeFormatOptions = withDate
    ? { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }
    : { hour: "2-digit", minute: "2-digit" }
  try {
    return date.toLocaleString(undefined, options)
  } catch {
    return date.toISOString()
  }
}

// ---- pay-as-you-go wallets (DeepSeek balance, MiniMax account balance) ----
// One shared rule for both "算力" wallets, in CNY: warn at or below ¥50, danger
// at or below ¥10. `OC_TASKBAR_PAYG_LOW=50,10` overrides the pair.
export type PaygThresholds = { readonly warn: number; readonly danger: number }
const PAYG_WARN = 50
const PAYG_DANGER = 10
export function paygThresholds(env: Record<string, string | undefined> = process.env): PaygThresholds {
  const parsed = (env.OC_TASKBAR_PAYG_LOW ?? "")
    .split(/[\s,;]+/)
    .map((part) => numberOrUndefined(part))
    .filter((value): value is number => value !== undefined && value >= 0)
  if (parsed.length < 2) return { warn: PAYG_WARN, danger: PAYG_DANGER }
  const [warn, danger] = parsed
  // The warning threshold must sit above the danger one; an inverted pair such
  // as `5,20` is ignored instead of painting every balance red.
  if (warn < danger) return { warn: PAYG_WARN, danger: PAYG_DANGER }
  return { warn, danger }
}

export function paygLevel(cny: number, thresholds: PaygThresholds = { warn: PAYG_WARN, danger: PAYG_DANGER }): 0 | 1 | 2 {
  if (!Number.isFinite(cny)) return 0
  if (cny <= thresholds.danger) return 2
  if (cny <= thresholds.warn) return 1
  return 0
}

const deepseekLine = (json: any, now: number, env: Record<string, string | undefined> = process.env): QuotaLine => {
  const infos = Array.isArray(json?.balance_infos) ? json.balance_infos : []
  const info = infos.find((entry: any) => entry?.currency === "CNY") ?? infos[0]
  if (!info) throw new Error("empty balance")
  const total = finite(info.total_balance)
  const currency = String(info.currency ?? "")
  const symbol = currency === "CNY" ? "¥" : currency === "USD" ? "$" : `${currency} `
  // Thresholds are CNY amounts; a USD balance is compared at the fallback rate.
  const level =
    currency === "CNY"
      ? paygLevel(total, paygThresholds(env))
      : currency === "USD"
        ? paygLevel(total * USD_CNY_FALLBACK, paygThresholds(env))
        : total <= 0
          ? 2
          : 0
  const all = infos
    .map((entry: any) => `${entry?.currency ?? "?"} ${finite(entry?.total_balance).toFixed(2)}`)
    .join(" / ")
  return {
    label: "DeepSeek",
    short: `💠 DS ${symbol}${total.toFixed(2)}`,
    detail: `余额 ${symbol}${total.toFixed(2)} · 可用 ${json?.is_available === false ? "否" : "是"} · 充值 ${symbol}${finite(info.topped_up_balance).toFixed(2)} / 赠送 ${symbol}${finite(info.granted_balance).toFixed(2)}${infos.length > 1 ? ` · ${all}` : ""}`,
    low: level > 0,
    ...(level > 0 ? { severity: level as 1 | 2 } : {}),
    at: now,
  }
}

const zhipuPercent = (entry: any): number | undefined => {
  if (!entry) return undefined
  // A missing or non-numeric percentage used to collapse to 0 through
  // `finite`, which made an exhausted window look untouched.
  return numberOrUndefined(entry.percentage)
}

const zhipuLine = (entry: any, label: string, withDate: boolean, now: number, prefix = ""): QuotaLine | undefined => {
  if (!entry) return undefined
  const percent = zhipuPercent(entry)
  if (percent === undefined) return undefined
  const used = finite(entry.currentValue)
  const limit = finite(entry.usage)
  // Thresholds use the rounded value, the same number the UI prints.
  const shown = Math.round(percent)
  return {
    label,
    short: `${prefix}${label} ${shown}%`,
    detail: `${label} ${shown}%（${formatTokens(used)}/${formatTokens(limit)}） · 重置 ${resetText(entry.nextResetTime, withDate)}`,
    percent,
    low: shown >= 80,
    at: now,
  }
}

// ---- MiniMax M Plan ----
// Official CN endpoint (platform.minimax.cn FAQ). The response carries
// *remaining* percentages for a 5-hour and a weekly window: `*_time` fields
// are epoch milliseconds, `remains_time` / `weekly_remains_time` are
// remaining durations in milliseconds. The legacy count fields are 0 on M
// Plan, so they are only consulted when no percentage is present.
const MINIMAX_URL = "https://www.minimax.cn/v1/token_plan/remains"
const MINIMAX_MODELS = new Set(["general"])
const MINIMAX_ICON = "🚀"
// The endpoint answers with HTTP 200 even on failure, so the decision is made
// on `base_resp.status_code`. These codes mean the key cannot show a plan:
// `2062` no active subscription (third-party report), `1016` invalid key and
// `1003` key not allowed (official docs), `1004` / `2049` key rejected or
// wrong region (third-party reports). Anything else stays a transient error.
const MINIMAX_GONE_CODES = new Set(["2062", "1016", "1003", "1004", "2049"])
const MINIMAX_PAST_MS = 24 * 3_600_000
const MINIMAX_FUTURE_MS = 30 * 24 * 3_600_000
// A window whose reset time lies this far in the past belongs to a subscription
// that has ended: the API kept returning its last snapshot. 15 minutes absorbs
// clock skew and the short lag between a reset and the next refresh.
const MINIMAX_EXPIRY_GRACE_MS = 15 * 60_000

const httpsUrl = (override: string | undefined, fallback: string): string => {
  const trimmed = override?.trim()
  if (!trimmed) return fallback
  try {
    const url = new URL(trimmed)
    return url.protocol === "https:" ? url.toString() : fallback
  } catch {
    return fallback
  }
}

/** `OC_TASKBAR_MINIMAX_URL` may point elsewhere, but never over plain HTTP. */
export const minimaxUrl = (env: Record<string, string | undefined> = process.env): string =>
  httpsUrl(env.OC_TASKBAR_MINIMAX_URL, MINIMAX_URL)

// Pay-as-you-go wallet balance. Not in the public inference docs (the documented
// `/v1/admin/balance` needs an Admin Key that normal users do not have), but it
// is the endpoint MiniMax's own CLI uses and it answers a normal inference key
// with `base_resp.status_code = 0`. Rejections arrive as HTTP 200 + a non-zero
// `base_resp.status_code` (e.g. 1004), so the body code decides.
const MINIMAX_BALANCE_URL = "https://api.minimax.cn/account/query_balance"
// Rejections observed / expected for the wallet endpoint: HTTP 401/403 and body
// code `1004` (verified with a bogus key). `1016` / `1003` / `2049` carry the
// same "key refused" meaning as on the plan endpoint. `2062` ("no active
// subscription") is plan-only and must NOT hide a wallet holding real money.
const MINIMAX_BALANCE_GONE_CODES = new Set(["1016", "1003", "1004", "2049"])

/** `OC_TASKBAR_MINIMAX_BALANCE_URL` may point elsewhere, but never over plain HTTP. */
export const minimaxBalanceUrl = (env: Record<string, string | undefined> = process.env): string =>
  httpsUrl(env.OC_TASKBAR_MINIMAX_BALANCE_URL, MINIMAX_BALANCE_URL)

/** Parses an `account/query_balance` body into a wallet line (CNY). */
export const minimaxBalanceLine = (
  json: any,
  now: number,
  env: Record<string, string | undefined> = process.env,
): QuotaLine => {
  const base = json?.base_resp
  if (base && typeof base === "object" && base.status_code !== undefined && String(base.status_code) !== "0") {
    const code = String(base.status_code)
    if (MINIMAX_BALANCE_GONE_CODES.has(code)) throw gone(`code ${code} (balance key rejected)`)
    throw new Error(`code ${code}`)
  }
  const available = numberOrUndefined(json?.available_amount)
  if (available === undefined) throw new Error("no balance")
  const cash = finite(json?.cash_balance)
  const voucher = finite(json?.voucher_balance)
  const credit = finite(json?.credit_balance)
  const owed = finite(json?.owed_amount)
  const level: 0 | 1 | 2 = Math.max(paygLevel(available, paygThresholds(env)), owed > 0 ? 2 : 0) as 0 | 1 | 2
  return {
    label: "MiniMax PAYG",
    short: `💰 MM ¥${available.toFixed(2)}`,
    detail: `可用 ¥${available.toFixed(2)} · 现金 ¥${cash.toFixed(2)} · 代金券 ¥${voucher.toFixed(2)} · 信用 ¥${credit.toFixed(2)} · 欠费 ¥${owed.toFixed(2)}`,
    low: level > 0,
    ...(level > 0 ? { severity: level } : {}),
    at: now,
  }
}

const timeNumber = (value: unknown): number | undefined => {
  const n = numberOrUndefined(value)
  if (n !== undefined) return n
  if (typeof value !== "string" || value.trim() === "") return undefined
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

/** Epoch milliseconds for an absolute field, accepting seconds as a fallback. */
const absoluteMs = (value: unknown, now: number): number | undefined => {
  const n = timeNumber(value)
  if (n === undefined) return undefined
  for (const ms of [n, n * 1000]) if (ms >= now - MINIMAX_PAST_MS && ms <= now + MINIMAX_FUTURE_MS) return ms
  return undefined
}

/** Milliseconds left for a duration field, accepting seconds as a fallback. */
const durationMs = (value: unknown): number | undefined => {
  const n = numberOrUndefined(value)
  if (n === undefined || n <= 0) return undefined
  for (const ms of [n, n * 1000]) if (ms <= MINIMAX_FUTURE_MS) return ms
  return undefined
}

const windowEnd = (entry: any, endKey: string, remainsKey: string, now: number): number | undefined => {
  const end = absoluteMs(entry?.[endKey], now)
  if (end !== undefined) return end
  const left = durationMs(entry?.[remainsKey])
  return left === undefined ? undefined : now + left
}

const windowPercent = (entry: any, remainingKey: string, totalKey: string, usageKey: string): number | undefined => {
  const remaining = numberOrUndefined(entry?.[remainingKey])
  // Tolerate float drift at the edges: dropping the main number over 100.0000001
  // would hide the window entirely.
  if (remaining !== undefined)
    return remaining >= -1 && remaining <= 101 ? Math.min(100, Math.max(0, 100 - remaining)) : undefined
  // Legacy shape: third-party reports say `usage_count` holds the *remaining*
  // count even though it is named usage. That is unverified — M Plan returns 0
  // for every count, so this only matters if the response shape changes.
  const total = numberOrUndefined(entry?.[totalKey])
  const left = numberOrUndefined(entry?.[usageKey])
  if (total === undefined || left === undefined || total <= 0 || left < 0 || left > total) return undefined
  return ((total - left) / total) * 100
}

const minimaxLine = (
  label: string,
  percent: number | undefined,
  endMs: number | undefined,
  withDate: boolean,
  warns: boolean,
  now: number,
): QuotaLine | undefined => {
  if (percent === undefined) return undefined
  const used = Math.round(percent)
  return {
    label,
    short: `${MINIMAX_ICON} MM ${label} ${used}%`,
    detail: `${label} 已用 ${used}%（剩余 ${Math.round(100 - percent)}%）· 重置 ${endMs === undefined ? "—" : resetText(endMs, withDate)}`,
    percent,
    // Only the weekly window raises warnings: M4 does not consume the 5-hour
    // window, so a 5-hour figure must never alarm on its own. The threshold
    // uses the rounded value, the same number the UI prints.
    low: warns && used >= 80,
    at: now,
  }
}

/** Parses a `token_plan/remains` body into the 5-hour and weekly windows. */
export const minimaxLines = (json: any, now: number): { five?: QuotaLine; week?: QuotaLine } => {
  const base = json?.base_resp
  if (base && typeof base === "object" && base.status_code !== undefined && String(base.status_code) !== "0") {
    const code = String(base.status_code)
    if (MINIMAX_GONE_CODES.has(code)) throw gone(`code ${code} (no active subscription)`)
    throw new Error(`code ${code}`)
  }
  const list = Array.isArray(json?.model_remains) ? json.model_remains : []
  // Never fall back to "the first entry": a video-only row would otherwise be
  // reported as the M Plan quota.
  const entry = list.find((item: any) => MINIMAX_MODELS.has(String(item?.model_name ?? "").toLowerCase()))
  if (!entry) {
    // An account without an active subscription simply has no `general`
    // window. Treating that as a transient error made sticky last-good keep
    // the expired plan on screen forever.
    const seen = list
      .slice(0, 5)
      .map((item: any) => String(item?.model_name ?? "?"))
      .join(",")
    throw gone(seen ? `no general model_remains (saw: ${seen})` : "no general model_remains")
  }
  // A window whose end time is already well in the past cannot belong to a
  // live subscription: hide that window, and when nothing usable is left the
  // whole plan is treated as gone so every M Plan display disappears.
  const expired = (endMs: number | undefined): boolean => endMs !== undefined && endMs < now - MINIMAX_EXPIRY_GRACE_MS
  const fiveEnd = windowEnd(entry, "end_time", "remains_time", now)
  const weekEnd = windowEnd(entry, "weekly_end_time", "weekly_remains_time", now)
  const fiveExpired = expired(fiveEnd)
  const weekExpired = expired(weekEnd)
  const five = fiveExpired
    ? undefined
    : minimaxLine(
        "5h",
        windowPercent(entry, "current_interval_remaining_percent", "current_interval_total_count", "current_interval_usage_count"),
        fiveEnd,
        false,
        false,
        now,
      )
  const week = weekExpired
    ? undefined
    : minimaxLine(
        "周",
        windowPercent(entry, "current_weekly_remaining_percent", "current_weekly_total_count", "current_weekly_usage_count"),
        weekEnd,
        true,
        true,
        now,
      )
  if (!five && !week) {
    if (fiveExpired || weekExpired) throw gone("windows expired (subscription ended)")
    throw new Error("no usable window")
  }
  return { five, week }
}

/**
 * A MiniMax 5-hour window nothing has used yet stays out of the UI: M4 spends
 * the weekly window only, so an untouched window is noise. Shared by the
 * sidebar and `/quota` so the two cannot drift apart. The threshold matches
 * what is displayed — a window that rounds to `0%` counts as unused.
 */
export const usedMinimaxFive = (line: QuotaLine | undefined): QuotaLine | undefined =>
  line && Math.round(line.percent ?? 0) > 0 ? line : undefined

// Zhipu answers with HTTP 200 even when the key is rejected, so the decision is
// made on the body code. These mean there is no usable plan behind the key:
// `401` / `1000` / `1001` / `1003` / `1005` are authentication failures and
// `1309` is "GLM Coding Plan 套餐已到期" (documented for the chat API; whether
// the quota endpoint returns it is unverified). Anything else stays transient.
const ZHIPU_GONE_CODES = new Set(["401", "1000", "1001", "1003", "1005", "1309"])

/**
 * Display severity shared by the sidebar and the footer: 0 normal, 1 warning,
 * 2 danger. A window that does not raise `low` never colors (the MiniMax
 * 5-hour window is informational only), and a low balance without a percentage
 * is always danger. The thresholds read the rounded percentage, which is what
 * the UI prints: a window shown as "80%" must not stay uncolored.
 */
export const quotaLevel = (line: QuotaLine | undefined): 0 | 1 | 2 => {
  if (!line?.low) return 0
  if (line.severity === 1 || line.severity === 2) return line.severity
  return line.percent !== undefined && Math.round(line.percent) < 95 ? 1 : 2
}

/** How many providers raise a warning — one per provider, not per window. */
export const lowProviderCount = (state: QuotaState): number =>
  (state.deepseek?.low ? 1 : 0) +
  (state.zhipuFive?.low || state.zhipuWeek?.low ? 1 : 0) +
  (state.minimaxWeek?.low ? 1 : 0) +
  (state.minimaxBalance?.low ? 1 : 0)

// `minimax` / `mm` covers both MiniMax channels; `mmplan` / `mmpayg` hide one.
const PROVIDER_ALIASES = new Map<string, ReadonlyArray<QuotaProvider>>([
  ["deepseek", ["deepseek"]],
  ["ds", ["deepseek"]],
  ["zhipu", ["zhipu"]],
  ["zai", ["zhipu"]],
  ["bigmodel", ["zhipu"]],
  ["glm", ["zhipu"]],
  ["minimax", ["minimax", "minimaxPayg"]],
  ["mm", ["minimax", "minimaxPayg"]],
  ["mmplan", ["minimax"]],
  ["mmpayg", ["minimaxPayg"]],
  ["mmbalance", ["minimaxPayg"]],
])

/** `OC_TASKBAR_HIDE=deepseek,zhipu,minimax` hides providers by hand (aliases: ds, glm, zai, bigmodel, mm, mmplan, mmpayg). */
export const hiddenProviders = (env: Record<string, string | undefined> = process.env): ReadonlySet<QuotaProvider> => {
  const hidden = new Set<QuotaProvider>()
  for (const part of (env.OC_TASKBAR_HIDE ?? "").split(/[\s,;]+/)) {
    for (const provider of PROVIDER_ALIASES.get(part.trim().toLowerCase()) ?? []) hidden.add(provider)
  }
  return hidden
}

/** Each channel resolves on its own: DeepSeek wallet, Zhipu windows, MiniMax M Plan windows, MiniMax wallet. */
export async function fetchQuota(
  keys: ProviderKeys,
  options?: {
    readonly fetchImpl?: FetchLike
    readonly now?: number
    readonly env?: Record<string, string | undefined>
  },
): Promise<QuotaState> {
  const now = options?.now ?? Date.now()
  const env = options?.env ?? process.env
  const fetchImpl = options?.fetchImpl ?? ((globalThis as any).fetch as FetchLike)
  const hidden = hiddenProviders(env)
  const errors: string[] = []
  const tasks: Promise<void>[] = []
  let deepseek: QuotaLine | undefined
  let zhipuFive: QuotaLine | undefined
  let zhipuWeek: QuotaLine | undefined
  let minimaxFive: QuotaLine | undefined
  let minimaxWeek: QuotaLine | undefined
  let minimaxBalance: QuotaLine | undefined
  const status: Record<QuotaProvider, QuotaStatus> = {
    deepseek: hidden.has("deepseek") || !keys.deepseek ? "none" : "error",
    zhipu: hidden.has("zhipu") || !keys.zhipu ? "none" : "error",
    minimax: hidden.has("minimax") || !keys.minimax ? "none" : "error",
    minimaxPayg: hidden.has("minimaxPayg") || !keys.minimaxPayg ? "none" : "error",
  }
  // A rejected provider is hidden: nothing is kept and nothing is reported as
  // an error. Every other failure keeps the last good lines through mergeQuota.
  const track = (provider: QuotaProvider, task: Promise<unknown>) => {
    tasks.push(
      task.then(
        () => {
          status[provider] = "ok"
        },
        (error) => {
          if (error?.gone === true) {
            status[provider] = "gone"
            // Keep the reason: a provider that vanished must be diagnosable
            // from the probe line (`errors=`) and not look like a silent bug.
            errors.push(`${provider}: gone: ${String(error?.message ?? error)}`)
            return
          }
          status[provider] = "error"
          errors.push(`${provider}: ${String(error?.message ?? error)}`)
        },
      ),
    )
  }

  if (keys.deepseek && !hidden.has("deepseek")) {
    track(
      "deepseek",
      getJson("https://api.deepseek.com/user/balance", keys.deepseek, fetchImpl).then((json) => {
        deepseek = deepseekLine(json, now, env)
      }),
    )
  }

  if (keys.zhipu && !hidden.has("zhipu")) {
    track(
      "zhipu",
      getJson("https://open.bigmodel.cn/api/monitor/usage/quota/limit", keys.zhipu, fetchImpl).then((json) => {
        if (json?.code !== undefined && String(json.code) !== "200") {
          if (ZHIPU_GONE_CODES.has(String(json.code))) throw gone(`code ${json.code} (no usable plan)`)
          throw new Error(`code ${json.code}`)
        }
        const limits = Array.isArray(json?.data?.limits) ? json.data.limits : []
        const credits = limits.filter((entry: any) => entry?.type === "CREDIT_LIMIT")
        // A successful answer without any plan window means there is no
        // subscription behind this key (expired, cancelled, or pay-as-you-go).
        if (credits.length === 0) throw gone("no CREDIT_LIMIT (no plan window)")
        const five = credits.find((entry: any) => finite(entry?.unit) === 3 && finite(entry?.number) === 5) ?? credits[0]
        const week = credits.find((entry: any) => finite(entry?.unit) === 6 && finite(entry?.number) === 1) ?? credits[1]
        zhipuFive = zhipuLine(five, "5h", false, now, "⚡ GLM ")
        zhipuWeek = zhipuLine(week, "周", true, now)
        if (!zhipuFive && !zhipuWeek) throw new Error("percent missing")
        // One unusable window does not fail the provider — the other window is
        // still good — but it must not vanish without a trace in the probe. The
        // "note" prefix keeps it apart from a real failure on the probe line.
        if (five && !zhipuFive) errors.push("zhipu: note percent missing (5h)")
        if (week && !zhipuWeek) errors.push("zhipu: note percent missing (周)")
      }),
    )
  }

  if (keys.minimax && !hidden.has("minimax")) {
    track(
      "minimax",
      getJson(minimaxUrl(env), keys.minimax, fetchImpl, { "Content-Type": "application/json" }).then((json) => {
        const lines = minimaxLines(json, now)
        minimaxFive = lines.five
        minimaxWeek = lines.week
      }),
    )
  }

  if (keys.minimaxPayg && !hidden.has("minimaxPayg")) {
    track(
      "minimaxPayg",
      getJson(minimaxBalanceUrl(env), keys.minimaxPayg, fetchImpl).then((json) => {
        minimaxBalance = minimaxBalanceLine(json, now, env)
      }),
    )
  }

  await Promise.all(tasks)
  return { deepseek, zhipuFive, zhipuWeek, minimaxFive, minimaxWeek, minimaxBalance, at: now, errors, status }
}

/** Merge a fresh quota response with the last good values (sticky per provider). */
export function mergeQuota(previous: QuotaState | undefined, fresh: QuotaState): QuotaState {
  // Only a transient failure keeps the last good lines: a provider that is
  // gone (expired / cancelled / key rejected) or unconfigured must disappear.
  const statusOf = (provider: QuotaProvider): QuotaStatus => fresh.status?.[provider] ?? "error"
  const keep = (provider: QuotaProvider, next: QuotaLine | undefined, old: QuotaLine | undefined) =>
    statusOf(provider) === "error" ? old : next
  const deepseek = keep("deepseek", fresh.deepseek, previous?.deepseek)
  const zhipuFive = keep("zhipu", fresh.zhipuFive, previous?.zhipuFive)
  const zhipuWeek = keep("zhipu", fresh.zhipuWeek, previous?.zhipuWeek)
  const minimaxFive = keep("minimax", fresh.minimaxFive, previous?.minimaxFive)
  const minimaxWeek = keep("minimax", fresh.minimaxWeek, previous?.minimaxWeek)
  const minimaxBalance = keep("minimaxPayg", fresh.minimaxBalance, previous?.minimaxBalance)
  const taken = (provider: QuotaProvider, next: QuotaLine | undefined) => statusOf(provider) !== "error" && Boolean(next)
  const freshAny =
    taken("deepseek", fresh.deepseek) ||
    taken("zhipu", fresh.zhipuFive) ||
    taken("zhipu", fresh.zhipuWeek) ||
    taken("minimax", fresh.minimaxFive) ||
    taken("minimax", fresh.minimaxWeek) ||
    taken("minimaxPayg", fresh.minimaxBalance)
  const mergedAny = Boolean(deepseek || zhipuFive || zhipuWeek || minimaxFive || minimaxWeek || minimaxBalance)
  return {
    deepseek,
    zhipuFive,
    zhipuWeek,
    minimaxFive,
    minimaxWeek,
    minimaxBalance,
    // Only a line that actually came from the fresh answer counts as fresh: a
    // failed refresh must not make stale values look newly updated, and a
    // provider that is hidden leaves no timestamp behind.
    at: freshAny ? fresh.at : mergedAny ? previous?.at : undefined,
    errors: fresh.errors,
    status: fresh.status,
  }
}

export function ageText(at: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000))
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`
  if (seconds < 86_400) return `${Math.round(seconds / 3600)}h`
  return `${Math.round(seconds / 86_400)}d`
}

// ---- MiniMax cost split ----
// MiniMax runs on two providers at once (subscription and pay-as-you-go), both
// of which the catalog prices in USD. Cost must be attributed per provider id:
// labeling pay-as-you-go spend as "in subscription" would misstate real money.
const isMinimaxProvider = (provider: string): boolean => /minimax/i.test(provider)
const isMinimaxPlanProvider = (provider: string): boolean => /coding-plan|token-plan/i.test(provider)

export function minimaxCostSplit(stats: DailyStats | undefined): { readonly plan: number; readonly payg: number } {
  let plan = 0
  let payg = 0
  for (const row of stats?.models ?? []) {
    if (!isMinimaxProvider(String(row.provider ?? ""))) continue
    if (isMinimaxPlanProvider(String(row.provider ?? ""))) plan += finite(row.cost)
    else payg += finite(row.cost)
  }
  return { plan, payg }
}

// ---- model + effort (variant) display ----
// opencode records the effort in `Model.Ref.variant` (e.g. "high", "max").
// Both MiniMax providers serve models with the same id (`MiniMax-M4`), so the
// channel suffix (subscription vs pay-as-you-go) is part of the display.
export type ModelRefLike = {
  readonly providerID?: unknown
  readonly id?: unknown
  readonly variant?: unknown
}

export type MinimaxChannel = "plan" | "payg"

export function minimaxChannel(providerID: unknown): MinimaxChannel | undefined {
  const provider = String(providerID ?? "")
  if (!isMinimaxProvider(provider)) return undefined
  return isMinimaxPlanProvider(provider) ? "plan" : "payg"
}

/** Short model name: `MiniMax-M4` → `M4`, `glm-5.4` → `GLM-5.4`, vendor prefix dropped. */
export function shortModel(ref: ModelRefLike | undefined): string | undefined {
  if (!ref) return undefined
  const provider = String(ref.providerID ?? "")
  let id = String(ref.id ?? "").trim()
  if (!id) return undefined
  const slash = id.lastIndexOf("/")
  if (slash >= 0 && slash < id.length - 1) id = id.slice(slash + 1)
  if (isMinimaxProvider(provider)) id = id.replace(/^minimax[-_]?/i, "")
  else if (/zhipu|zai|bigmodel|glm/i.test(provider)) id = id.replace(/^glm[-_]?/i, "GLM-")
  const chars = Array.from(id)
  return chars.length > 14 ? `${chars.slice(0, 13).join("")}…` : id
}

/**
 * `M4#high·订阅` / `M4#max·payg`: model, effort and (for MiniMax) channel.
 * `fallbackVariant` is the model's provider default effort; when neither it
 * nor an explicit variant is known the effort is shown as "-" rather than
 * guessed. Returns undefined when there is no model to show.
 */
export function modelTag(
  ref: ModelRefLike | undefined,
  options: { readonly fallbackVariant?: string; readonly lang?: string } = {},
): string | undefined {
  const name = shortModel(ref)
  if (!name) return undefined
  const explicit = String(ref?.variant ?? "").trim()
  const variant = explicit || String(options.fallbackVariant ?? "").trim() || "-"
  const channel = minimaxChannel(ref?.providerID)
  const zh = String(options.lang ?? "zh").toLowerCase().startsWith("zh")
  const suffix = channel ? `·${channel === "plan" ? (zh ? "订阅" : "plan") : zh ? "算力" : "payg"}` : ""
  return `${name}#${variant}${suffix}`
}

/**
 * Second line under a task row: `GLM-5.4 · max` / `M4 · high · 订阅` (two-line
 * layout keeps the model readable in a narrow sidebar without squeezing the
 * title). Same inputs as `modelTag`; undefined when there is no model.
 */
export function modelLine(
  ref: ModelRefLike | undefined,
  options: { readonly fallbackVariant?: string; readonly lang?: string } = {},
): string | undefined {
  const name = shortModel(ref)
  if (!name) return undefined
  const explicit = String(ref?.variant ?? "").trim()
  const variant = explicit || String(options.fallbackVariant ?? "").trim() || "-"
  const channel = minimaxChannel(ref?.providerID)
  const zh = String(options.lang ?? "zh").toLowerCase().startsWith("zh")
  const suffix = channel ? ` · ${channel === "plan" ? (zh ? "订阅" : "plan") : zh ? "算力" : "payg"}` : ""
  return `${name} · ${variant}${suffix}`
}

/** Full model reference for the expanded task row: `minimax-cn/MiniMax-M4#high · agent`. */
export function modelFull(ref: ModelRefLike | undefined, agent?: string): string | undefined {
  if (!ref) return undefined
  const id = String(ref.id ?? "").trim()
  if (!id) return undefined
  const provider = String(ref.providerID ?? "").trim()
  const variant = String(ref.variant ?? "").trim()
  const base = `${provider ? `${provider}/` : ""}${id}${variant ? `#${variant}` : ""}`
  return agent ? `${base} · ${agent}` : base
}
