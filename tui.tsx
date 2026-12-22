import { Plugin } from "@opencode/plugin/tui"
import { createEffect, createMemo, createRoot, createSignal, For, on, Show } from "solid-js"
import { appendFileSync } from "node:fs"
import {
  ageText,
  contextUsage,
  currencyFor,
  dailyStats,
  fetchQuota,
  formatMoney,
  formatPercent,
  formatTokens,
  USD_CNY_FALLBACK,
  gitStats,
  hiddenProviders,
  localTimezone,
  lowProviderCount,
  mergeQuota,
  minimaxCostSplit,
  minimaxUrl,
  modelFull,
  modelLine,
  modelTag,
  quotaLevel,
  usedMinimaxFive,
  providerCost,
  readProviderKeys,
  startOfMonth,
  startOfToday,
  tokensTotal,
  type ContextUsage,
  type DailyStats,
  type GitStats,
  type ModelRefLike,
  type QuotaLine,
  type QuotaState,
} from "./statusline"

// Opt-in diagnostics: set OC_TASKBAR_PROBE=<file> to append a line whenever
// the plugin sets up, the store is created, or the task total changes. Zero
// I/O otherwise.
const PROBE = process.env.OC_TASKBAR_PROBE
const probe = (msg: string) => {
  if (!PROBE) return
  try {
    appendFileSync(PROBE, `${new Date().toISOString()} ${msg}\n`)
  } catch {
    /* probe failures must never break rendering */
  }
}

// How long completed tasks stay visible before fading out.
const RETAIN_MS = 30_000

// While no sidebar has ever mounted (narrow terminal), re-hydrate agent
// families on this cadence so the footer fallback still sees fresh subagents.
const FALLBACK_POLL_MS = 30_000

// Belt-and-braces reconcile cadence for the shell buckets: raw events lost
// while disconnected are never replayed, so every known location is re-listed
// over HTTP on this cadence (see the reconnect self-heal in createTaskStore).
const RESYNC_MS = 60_000

// Background subagent jobs are listed every 10s. This is the only source that
// still shows a completed-but-unconsumed job after a platform wakeup loss
// (issue #1); keep it independent from the session diff channel.
const JOB_POLL_MS = 10_000
// How long a child seen in the job channel is protected from the session-diff
// completion path. Bounded so a direct follow-up in that child tab later is
// treated as ordinary foreground work again.
const JOB_HISTORY_MS = 5 * 60_000

// Today's token/cost aggregate (one SQLite rollup on the server).
const STATS_POLL_MS = 60_000

// Provider balances change slowly; manual /quota always forces a refresh.
const QUOTA_TTL_MS = 5 * 60_000

// Working-tree status is cheap on normal repos but can be slow on huge ones.
const GIT_POLL_MS = 30_000

// Multiple completions inside this window are merged into one notification:
// the host shows attention popups one at a time, so a burst otherwise queues
// for minutes.
const NOTIFY_WINDOW_MS = 2_000

// Live USD/CNY rate: refresh twice a day, fall back to the cached value, then
// to a conservative constant. The endpoint carries the rate date and needs no
// key; jsDelivr is reachable from the environments this plugin runs in.
const FX_URL = "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json"
const FX_TTL_MS = 6 * 60 * 60_000
const FX_TIMEOUT_MS = 5_000

const short = (id: string) => id.slice(-6)

// ---------------------------------------------------------------------------
// Localization. The display language follows the root session's title — the
// host generates it from the user's first message, so it tracks the language
// the user writes in. OC_TASKBAR_LANG=zh|en forces a pack and skips
// detection. Adding a language = adding one entry to PACKS.
// ---------------------------------------------------------------------------

type Lang = "zh" | "en"

const ENV_LANG: Lang | undefined =
  process.env.OC_TASKBAR_LANG === "zh" || process.env.OC_TASKBAR_LANG === "en" ? process.env.OC_TASKBAR_LANG : undefined

const HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g
const KANA_HANGUL = /[\u3040-\u30ff\uac00-\ud7af]/g

function detectLang(text: string): Lang {
  const han = text.match(HAN)?.length ?? 0
  if (han === 0) return "en"
  // Kana/Hangul means Japanese/Korean — no packs for those yet, so fall back
  // to English rather than showing Chinese strings.
  if ((text.match(KANA_HANGUL)?.length ?? 0) > 0) return "en"
  const letters = text.match(/[A-Za-z]/g)?.length ?? 0
  return letters === 0 || han * 10 >= letters ? "zh" : "en"
}

type ShellKey = "test" | "build" | "install" | "commit" | "sync" | "search" | "inspect" | "copy" | "move" | "http"

type Pack = {
  readonly header: string
  readonly idle: string
  readonly doneSuffix: string
  readonly terminal: string
  readonly agent: string
  readonly rootBusy: string
  readonly notifyDone: (label: string) => string
  readonly notifyAgents: (count: number) => string
  readonly notifyRoots: (count: number) => string
  readonly notifyShells: (count: number) => string
  readonly notifyJoin: string
  readonly shell: {
    readonly label: Record<ShellKey, string>
    readonly other: string
    readonly run: (cmd: string) => string
    readonly copyOne: (name: string) => string
    readonly moveOne: (name: string) => string
  }
  readonly footer: {
    readonly tasks: (running: number, done: number) => string
    readonly doneOnly: (done: number) => string
    readonly quotaWarn: (count: number) => string
  }
  readonly status: {
    readonly header: string
    readonly context: string
    readonly session: string
    readonly today: string
    readonly quota: string
    readonly model: string
    // Quota groups: subscription windows vs pay-as-you-go wallets.
    readonly plans: string
    readonly payg: string
    readonly paygShort: string
    readonly plansTitle: string
    readonly paygTitle: string
    readonly git: string
    readonly unacked: (count: number) => string
    readonly unackedTitle: string
    readonly ack: string
    readonly ackAll: string
    readonly open: string
    readonly none: string
    readonly settingsTitle: string
    readonly refresh: string
    readonly quotaTitle: string
    readonly noQuota: string
    readonly mPlanNote: string
    readonly inPlan: string
    readonly inPlanMonth: (amount: string) => string
  }
}

const PACKS: Record<Lang, Pack> = {
  zh: {
    header: "📋 后台任务",
    idle: "😴 暂无任务",
    doneSuffix: " · 完成了",
    terminal: "终端",
    agent: "子代理",
    rootBusy: "主会话进行中",
    notifyDone: (label) => `✅ ${label} 完成了`,
    notifyAgents: (n) => `✅ ${n} 个子代理完成了`,
    notifyRoots: (n) => `✅ ${n} 个主会话完成了`,
    notifyShells: (n) => `✅ ${n} 个后台命令完成了`,
    notifyJoin: "；",
    shell: {
      label: {
        test: "运行测试",
        build: "构建项目",
        install: "安装依赖",
        commit: "提交代码",
        sync: "同步仓库",
        search: "检索文件",
        inspect: "查看变更",
        copy: "复制文件",
        move: "移动文件",
        http: "网络请求",
      },
      other: "后台命令",
      run: (cmd) => `运行 ${cmd}`,
      copyOne: (name) => `复制 · ${name}`,
      moveOne: (name) => `移动 · ${name}`,
    },
    footer: {
      tasks: (n, m) => (m > 0 ? `🏃${n} +${m}✅` : `🏃${n}`),
      doneOnly: (n) => `✅${n}`,
      quotaWarn: (n) => `⚠ 配额 ${n}`,
    },
    status: {
      header: "📊 用量",
      context: "Context",
      session: "本会话",
      today: "今日",
      quota: "配额",
      model: "模型",
      plans: "订阅",
      payg: "算力",
      paygShort: "算力",
      plansTitle: "订阅套餐",
      paygTitle: "算力按量",
      git: "Git",
      unacked: (n) => `🎫 未确认 (${n})`,
      unackedTitle: "未确认的后台子代理",
      ack: "标记已读",
      ackAll: "全部已读",
      open: "打开子会话",
      none: "没有未确认的后台任务",
      settingsTitle: "📊 用量状态栏设置",
      refresh: "立即刷新",
      quotaTitle: "配额与用量",
      noQuota: "未找到可用的 DeepSeek / GLM / MiniMax 凭证",
      mPlanNote: "M Plan 为订阅制：金额按量价折算，订阅内不另行扣费",
      inPlan: "订阅内",
      inPlanMonth: (amount) => `（含 M Plan 订阅内 ${amount}）`,
    },
  },
  en: {
    header: "📋 Background",
    idle: "😴 all clear",
    doneSuffix: " · done",
    terminal: "terminal",
    agent: "subagent",
    rootBusy: "main session busy",
    notifyDone: (label) => `✅ ${label} finished`,
    notifyAgents: (n) => `✅ ${n} subagents finished`,
    notifyRoots: (n) => `✅ ${n} sessions finished`,
    notifyShells: (n) => `✅ ${n} background commands finished`,
    notifyJoin: "; ",
    shell: {
      label: {
        test: "Run tests",
        build: "Build project",
        install: "Install deps",
        commit: "Commit changes",
        sync: "Sync repo",
        search: "Search files",
        inspect: "Inspect changes",
        copy: "Copy files",
        move: "Move files",
        http: "HTTP request",
      },
      other: "background command",
      run: (cmd) => `Run ${cmd}`,
      copyOne: (name) => `Copy · ${name}`,
      moveOne: (name) => `Move · ${name}`,
    },
    footer: {
      tasks: (n, m) => (m > 0 ? `🏃${n} +${m}✅` : `🏃${n}`),
      doneOnly: (n) => `✅${n}`,
      quotaWarn: (n) => `⚠ quota ${n}`,
    },
    status: {
      header: "📊 Usage",
      context: "Context",
      session: "Session",
      today: "Today",
      quota: "Quota",
      model: "Model",
      plans: "Plans",
      payg: "Pay-as-you-go",
      paygShort: "payg",
      plansTitle: "Plans",
      paygTitle: "Pay-as-you-go",
      git: "Git",
      unacked: (n) => `🎫 unacked (${n})`,
      unackedTitle: "Unacked background subagents",
      ack: "Mark read",
      ackAll: "Mark all read",
      open: "Open child session",
      none: "No unacked background task",
      settingsTitle: "📊 Usage statusline settings",
      refresh: "Refresh now",
      quotaTitle: "Quota & usage",
      noQuota: "No usable DeepSeek / GLM / MiniMax credential found",
      mPlanNote: "M Plan is a subscription: amounts are pay-as-you-go equivalents, not extra charges",
      inPlan: "in plan",
      inPlanMonth: (amount) => ` (incl. ${amount} M Plan)`,
    },
  },
}

// ---------------------------------------------------------------------------
// Friendly task descriptions (heuristic — no LLM calls from a task bar).
// Raw commands / titles always survive in item.detail for click-to-expand.
// ---------------------------------------------------------------------------

const SHELL_ICON: Record<ShellKey, string> = {
  test: "🧪",
  build: "🔨",
  install: "📦",
  commit: "💾",
  sync: "🔄",
  search: "🔍",
  inspect: "📖",
  copy: "📂",
  move: "📂",
  http: "🌐",
}

// Strip the common "powershell -Command …" / "cmd /c …" / "sh -c …" wrappers
// so the classifier sees the inner command.
function unwrapCommand(raw: string): string {
  let s = raw.trim()
  for (let round = 0; round < 3; round++) {
    const m =
      s.match(/^(?:powershell|pwsh)(?:\.exe)?\s+(?:-{1,2}[A-Za-z]+\s+)*-(?:c|command)\s+([\s\S]+)$/i) ??
      s.match(/^cmd(?:\.exe)?\s+\/c\s+([\s\S]+)$/i) ??
      s.match(/^(?:sh|bash|zsh)(?:\.exe)?\s+(?:-{1,2}[A-Za-z]+\s+)*-c\s+([\s\S]+)$/i)
    if (!m) break
    let inner = m[1].trim()
    if (inner.length >= 2) {
      const q = inner[0]
      if ((q === '"' || q === "'") && inner.endsWith(q)) inner = inner.slice(1, -1)
    }
    s = inner.trim()
  }
  return s
}

// Positional args: skip leading flags, stop at the first flag after them
// (robocopy's "/XD .git" tail must not leak into the path garnish).
function positional(args: string[]): string[] {
  let i = 0
  while (i < args.length && /^[-/]/.test(args[i])) i++
  const out: string[] = []
  for (; i < args.length; i++) {
    if (/^[-/]/.test(args[i])) break
    out.push(args[i])
  }
  return out
}

const NPM_LIKE = new Set(["npm", "pnpm", "yarn", "bun", "deno", "npx", "bunx"])

function classifyShell(exe: string, args: string[]): ShellKey | undefined {
  const pos = positional(args)
  const first = pos[0] ?? ""
  if (exe === "git") {
    if (pos.includes("commit")) return "commit"
    if (first === "push" || first === "pull" || first === "fetch") return "sync"
    if (["status", "log", "diff", "show", "blame"].includes(first)) return "inspect"
    return undefined
  }
  if (NPM_LIKE.has(exe)) {
    const sub = first === "run" || first === "exec" ? pos[1] : first
    if (sub?.startsWith("test")) return "test"
    if (sub?.startsWith("build")) return "build"
    if (sub === "install" || sub === "i" || sub === "add") return "install"
    return undefined
  }
  switch (exe) {
    case "vitest":
    case "jest":
    case "mocha":
    case "pytest":
    case "py.test":
      return "test"
    case "go":
    case "cargo":
      if (first === "test") return "test"
      if (first === "build") return "build"
      if (exe === "cargo" && first === "add") return "install"
      return undefined
    case "tsc":
    case "make":
    case "cmake":
    case "msbuild":
    case "webpack":
    case "vite":
      return "build"
    case "pip":
    case "pip3":
    case "uv":
      return first === "install" ? "install" : undefined
    case "rg":
    case "grep":
    case "findstr":
    case "find":
    case "fd":
    case "ls":
    case "dir":
    case "gci":
    case "Get-ChildItem":
    case "where":
    case "which":
      return "search"
    case "cat":
    case "type":
    case "head":
    case "tail":
      return "inspect"
    case "robocopy":
    case "xcopy":
    case "cp":
    case "copy":
    case "Copy-Item":
    case "scp":
    case "rsync":
      return "copy"
    case "mv":
    case "move":
    case "Move-Item":
      return "move"
    case "curl":
    case "wget":
    case "Invoke-WebRequest":
    case "Invoke-RestMethod":
    case "iwr":
      return "http"
    default:
      return undefined
  }
}

// Short basename of the last positional arg (the destination), for garnish.
function garnishPath(args: string[]): string | undefined {
  const pos = positional(args)
  const last = pos[pos.length - 1]
  if (!last) return undefined
  const name = last.split(/[\\/]/).filter(Boolean).pop()
  if (!name || name.length > 24) return undefined
  return name
}

function describeShell(
  command: string | undefined,
  fallbackName: string,
  pack: Pack,
): { icon: string; label: string } {
  const raw = command?.trim()
  if (!raw) return { icon: "💻", label: pack.shell.run(fallbackName) }
  const body = unwrapCommand(raw)
  // Iterate segments ("cd … && <real command>") until one classifies — a bare
  // "cd" must never become the label. First segment's exe feeds the fallback.
  const segments = body
    .split(/&&|\|\||;|\n/)
    .map((s) => s.trim())
    .filter(Boolean)
  let firstExe: string | undefined
  for (const segment of segments) {
    const tokens = segment.split(/\s+/).filter(Boolean)
    if (tokens.length === 0) continue
    const exe = (tokens[0].split(/[\\/]/).pop() ?? tokens[0])
      .replace(/\.(exe|cmd|bat)$/i, "")
      .replace(/^"|"$/g, "")
    const args = tokens.slice(1).map((t) => t.replace(/^"|"$/g, ""))
    const key = classifyShell(exe, args)
    if (key === "copy" || key === "move") {
      const name = garnishPath(args)
      if (name) return { icon: SHELL_ICON[key], label: key === "copy" ? pack.shell.copyOne(name) : pack.shell.moveOne(name) }
    }
    if (key) return { icon: SHELL_ICON[key], label: pack.shell.label[key] }
    if (firstExe === undefined) firstExe = exe
  }
  // Fallback: only show the exe name when it reads like a command. Foreign
  // PowerShell snippets from other sessions ("$x = …", "[Console]::…") would
  // otherwise render as unreadable noise.
  const exe = firstExe || fallbackName
  if (!/^[A-Za-z][A-Za-z0-9._-]*$/.test(exe)) return { icon: "💻", label: pack.shell.other }
  return { icon: "💻", label: pack.shell.run(exe) }
}

// Sub-agent titles are already natural language (written by the parent model
// in the user's language); just pick a matching icon and trim noise.
const AGENT_ICON_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/(探索|检索|查找|搜索|调研|explor|investigat|research|scan)/i, "🔍"],
  [/(修复|改正|fix|patch|debug|bug)/i, "🔧"],
  [/(实现|编写|开发|添加|创建|重构|implement|write|creat|develop|refactor|build)/i, "✍️"],
  [/(审查|复查|检查|review|audit|inspect)/i, "🧐"],
  [/(测试|验证|test|verif)/i, "🧪"],
  [/(文档|注释|readme|document|comment)/i, "📝"],
]

function cleanTitle(title: string): string {
  return title
    .trim()
    .replace(/^[\s"'「『【（(-]+/, "")
    .replace(/[\s"'」』】）)-]+$/, "")
    .trim()
}

function describeAgent(
  title: string | undefined,
  fallbackName: string,
): { icon: string; label: string; detail?: string } {
  const cleaned = cleanTitle(title ?? "")
  if (!cleaned) return { icon: "🤖", label: fallbackName }
  for (const [pattern, icon] of AGENT_ICON_RULES) {
    if (pattern.test(cleaned)) return { icon, label: cleaned, detail: title }
  }
  return { icon: "🤖", label: cleaned, detail: title }
}

// ---------------------------------------------------------------------------
// Module-level singleton store.
//
// Slot components are re-created from scratch whenever the slot input changes
// (verified: switching tabs re-runs the sidebar render), so every signal,
// cache, and event subscription living inside a component dies with it — the
// root cause of "sidebar resets to Tasks — none after switching tabs" while
// the footer badge kept its (+N done) trail. All tracking therefore lives in
// ONE store under its own createRoot, created once per plugin load; badge
// components are thin views that can be torn down freely.
//
// Known dev-mode caveat: a plugin hot-reload loads this module again and
// builds a second store; the old root is never disposed, so until the TUI is
// restarted you may see duplicated probe lines / notification sounds.
// ---------------------------------------------------------------------------

type PtyInfo = { id: string; title?: string }

type TaskKind = "shell" | "agent" | "terminal" | "root"

type TaskItem = {
  readonly kind: TaskKind
  readonly id: string
  readonly icon: string
  readonly label: string
  readonly detail?: string
  // v1.9: muted second line under the label (`GLM-5.4 · max`, `M4 · high · 订阅`).
  readonly model?: string
  // Full `provider/model#variant · agent` reference for the expanded row.
  readonly full?: string
  // v1.2: busy root session of the tab being watched — muted rendering, and
  // excluded from the footer badge / completion trail (foreground work).
  readonly dim?: boolean
}

type CompletedItem = TaskItem & { readonly at: number; readonly silent?: boolean }

type JobStatus = "running" | "completed" | "error" | "cancelled"

// The experimental job API lists active and *unconsumed* background jobs. A
// completed job therefore remains visible when the host's wakeup/delivery
// chain loses the notification (issue #1) — the durable signal the session
// list cannot provide.
type JobInfo = {
  readonly id: string
  readonly sessionID?: string
  readonly childSessionID?: string
  readonly status: JobStatus
  readonly title?: string
  readonly description?: string
  readonly agent?: string
  readonly time?: { readonly started?: number; readonly completed?: number }
}

type UnackedJob = {
  readonly key: string
  readonly gen?: string
  readonly id: string
  readonly childSessionID?: string
  readonly parentSessionID?: string
  readonly label: string
  readonly status: JobStatus
  readonly at: number
  readonly agent?: string
}

type StatusPrefs = {
  context: boolean
  session: boolean
  today: boolean
  model: boolean
  quota: boolean
  git: boolean
  footer: boolean
}

const STATUS_DEFAULTS: StatusPrefs = {
  context: true,
  session: true,
  today: true,
  model: true,
  quota: true,
  git: true,
  footer: true,
}

const jobKey = (job: JobInfo): string =>
  `${job.id}:${job.time?.completed ?? job.time?.started ?? 0}`

// One background job id may host several generations (a child that reports to its
// parent and is resumed later). Notifications and the ledger dedupe across the
// "completed row seen" and "running row vanished" paths by generation, not by
// completion timestamp: both paths can observe the same generation minutes apart.
const jobGenKey = (job: JobInfo): string =>
  `${job.childSessionID ?? job.id}:${job.time?.started ?? 0}`

const jobLabel = (job: JobInfo, fallback: string): string => {
  const raw = cleanTitle(job.description ?? job.title ?? "")
  return raw || fallback
}

const jobIcon = (status: JobStatus): string =>
  status === "completed" ? "✅" : status === "error" ? "❌" : status === "cancelled" ? "⛔" : "🛰️"

type ShellList = NonNullable<ReturnType<Plugin.Context["data"]["shell"]["list"]>>
type SessionList = NonNullable<ReturnType<Plugin.Context["data"]["session"]["list"]>>

type TaskStore = ReturnType<typeof createTaskStore>
let store: TaskStore | undefined

function getStore(context: Plugin.Context): TaskStore {
  if (!store) store = createRoot(() => createTaskStore(context))
  return store
}

function createTaskStore(context: Plugin.Context) {
  const data = context.data
  // Hot reload loads this module again and builds a second store; the host does
  // not dispose the old root, so old pollers keep running. Only the newest
  // instance may settle jobs or notify, otherwise every deploy multiplies the
  // notification bursts until the TUI is restarted.
  const instance = ((globalThis as any).__ocTaskbarInstance =
    ((globalThis as any).__ocTaskbarInstance ?? 0) + 1)
  const active = () => ((globalThis as any).__ocTaskbarInstance ?? 0) === instance
  probe(`store create #${instance}`)

  // Completion toggles are read before the job poller starts, so queueing never
  // touches a later-declared binding.
  let notifyEnabled: () => boolean = () => true
  try {
    const [enabled] = context.storage.store("notify", { initial: true })
    if (typeof enabled === "function") notifyEnabled = () => Boolean(enabled())
  } catch {
    /* keep default */
  }
  // Root sessions complete on every Q&A round, so the 💬 channel gets its own
  // toggle (default on) — silencing it without losing shell/agent/terminal pings.
  let notifyRootEnabled: () => boolean = () => true
  try {
    const [rootEnabled] = context.storage.store("notifyRoot", { initial: true })
    if (typeof rootEnabled === "function") notifyRootEnabled = () => Boolean(rootEnabled())
  } catch {
    /* keep default */
  }

  // ---- currency: live USD/CNY, cached across restarts ----
  type FxState = { rate: number; at: number; source: string }
  const FX_INITIAL: FxState = { rate: USD_CNY_FALLBACK, at: 0, source: "default" }
  let fxStore: FxState | undefined
  let setFxStore: ((mutation: (draft: FxState) => void) => Promise<void>) | undefined
  const [fallbackFx, setFallbackFx] = createSignal<FxState>(FX_INITIAL)
  try {
    const [stored, setter] = context.storage.store<FxState>("fx", { initial: FX_INITIAL })
    fxStore = stored as FxState
    setFxStore = setter
  } catch {
    /* in-memory fallback */
  }
  const fxState = (): FxState => fxStore ?? fallbackFx()
  const fxRate = (): number => {
    const env = Number(process.env.OC_TASKBAR_USD_CNY)
    if (Number.isFinite(env) && env > 0) return env
    const rate = Number(fxState().rate)
    return Number.isFinite(rate) && rate > 0 ? rate : USD_CNY_FALLBACK
  }
  let fxFetching = false
  async function refreshFx(force = false) {
    if (!active()) return
    const env = Number(process.env.OC_TASKBAR_USD_CNY)
    if (Number.isFinite(env) && env > 0) return
    if (!force && Date.now() - (Number(fxState().at) || 0) < FX_TTL_MS) return
    if (fxFetching) return
    fxFetching = true
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), FX_TIMEOUT_MS)
      const response = await fetch(FX_URL, { signal: controller.signal })
      clearTimeout(timer)
      if (!response.ok) throw new Error(`http ${response.status}`)
      const json: any = await response.json()
      const rate = Number(json?.usd?.cny)
      if (!(rate > 0 && rate < 100)) throw new Error("bad rate")
      const at = Date.now()
      if (setFxStore) {
        void setFxStore((draft) => {
          draft.rate = rate
          draft.at = at
          draft.source = "live"
        })
      } else {
        setFallbackFx({ rate, at, source: "live" })
      }
      probe(`fx live ${rate.toFixed(4)}`)
    } catch (error) {
      probe(`fx fail ${String(error)}`)
    } finally {
      fxFetching = false
    }
  }

  // Initial hydration lives in the shell channel and the session fallback
  // below — both run synchronously at store creation, never in onMount
  // (OpenTUI never fires onMount for slotted plugin components).

  // The sidebar passes its sessionID whenever a Taskbar mounts; terminal
  // listing, sub-session hydration, and language detection key off this
  // signal. The footer badge never overrides it (no id of its own), so it
  // mirrors the active sidebar.
  const [activeSession, setActiveSession] = createSignal<string | undefined>(undefined)
  const track = (id: string | undefined) => {
    if (id) setActiveSession(id)
  }

  // ---- display language: follows the root session title (generated from
  // the user's first message). Sticky on read failure — same principle as
  // every other read below. ENV_LANG pins it. ----
  let lastLang: Lang = ENV_LANG ?? "en"
  // Language backstop for footer-only mode (narrow terminal: no sidebar ever
  // calls track()) — seeded from root-session titles by fallbackHydrate.
  const [fallbackLang, setFallbackLang] = createSignal<Lang>(ENV_LANG ?? "en")
  const lang = createMemo<Lang>(() => {
    if (ENV_LANG) return ENV_LANG
    const id = activeSession()
    if (!id) return fallbackLang()
    try {
      const session = data.session.get(id)
      const root = session?.parentID ?? id
      const title = data.session.get(root)?.title
      if (title) lastLang = detectLang(title)
    } catch {
      /* keep last good language */
    }
    return lastLang
  })
  const pack = createMemo(() => PACKS[lang()])
  // Chinese readers get CNY by default; English keeps USD. Costs stay USD in
  // the stats payload and are converted only for display.
  const currency = () => currencyFor(lang(), "auto")
  const money = (usd: number) => formatMoney(usd, currency(), fxRate())
  const moneyBoth = (usd: number) => {
    const usdText = formatMoney(usd, "USD", fxRate())
    return currency() === "CNY" ? `${formatMoney(usd, "CNY", fxRate())} (${usdText})` : usdText
  }
  const fxNote = () => {
    const env = Number(process.env.OC_TASKBAR_USD_CNY)
    if (Number.isFinite(env) && env > 0) return "env"
    const at = Number(fxState().at) || 0
    return at ? `${ageText(at)} ago` : "default"
  }

  // ---- sub-agent families are lazy too: sync each family root once.
  // A failed sync un-marks the root so a later tab switch retries it. ----
  const hydratedRoots = new Set<string>()
  const hydrateRoot = (root: string) => {
    if (hydratedRoots.has(root)) return
    hydratedRoots.add(root)
    void data.session.sync(root, { children: true }).catch(() => {
      hydratedRoots.delete(root)
    })
  }
  createEffect(() => {
    const id = activeSession()
    if (!id) return
    let root: string
    try {
      root = data.session.get(id)?.parentID ?? id
    } catch {
      root = id
    }
    hydrateRoot(root)
  })

  // ---- running shells across ALL locations (v1.3) ----
  // The host buckets shells per location (directory + optional workspaceID)
  // and a no-argument data.shell.list() reads ONLY the default location's
  // bucket — shells started by sessions elsewhere (other project directories,
  // worktree/workspace locations) were invisible forever, and the old
  // re-sync covered the default bucket only, so they never healed either.
  // Own the channel: track every location this server works in, subscribe to
  // the raw shell events (each carries its location), and reconcile every
  // known bucket against the HTTP API.
  type LocationRef = { readonly directory: string; readonly workspaceID?: string }
  type ShellEntry = { readonly info: ShellList[number]; readonly bucket: string }

  // Bucket key normalized for Windows path drift (case, trailing separators):
  // the host's own key is a raw JSON.stringify of [directory, workspaceID],
  // which would split one project into buckets that never reconcile.
  const bucketKey = (ref: LocationRef): string => {
    const dir = process.platform === "win32" ? ref.directory.toLowerCase() : ref.directory
    return `${dir.replace(/[\\/]+$/, "")}|${ref.workspaceID ?? ""}`
  }

  const locations = new Map<string, LocationRef>()
  // Per-bucket event counter: a reconcile response older than the latest
  // event for its bucket is discarded (events are the fresher truth).
  const bucketDirty = new Map<string, number>()
  const [shellMap, setShellMap] = createSignal(new Map<string, ShellEntry>())

  const reconcileBucket = async (ref: LocationRef) => {
    const key = bucketKey(ref)
    const dirty = bucketDirty.get(key) ?? 0
    try {
      const response = await (
        context.client as { shell: { list: (input: unknown) => Promise<{ data?: ShellList }> } }
      ).shell.list({ location: { directory: ref.directory, workspaceID: ref.workspaceID } })
      if ((bucketDirty.get(key) ?? 0) !== dirty) return
      const list = response?.data ?? []
      setShellMap((previous) => {
        const next = new Map(previous)
        for (const [id, entry] of previous) if (entry.bucket === key) next.delete(id)
        for (const info of list) next.set(info.id, { info, bucket: key })
        return next
      })
      probe(`bucket ${key} -> ${list.length} running`)
    } catch {
      // Keep the last good entries: a failed read must never look like
      // "everything exited" (false completions + phantom notifications).
      probe(`bucket fail ${key}`)
    }
  }

  const registerLocation = (ref: LocationRef | undefined) => {
    if (!ref || typeof ref.directory !== "string" || ref.directory === "") return
    const key = bucketKey(ref)
    if (locations.has(key)) return
    locations.set(key, ref)
    probe(`location + ${key}`)
    void reconcileBucket(ref)
  }

  const reconcileAll = () => {
    for (const ref of locations.values()) void reconcileBucket(ref)
  }

  // Raw events bypass the data layer — including its silent drop of shell
  // events without a location and its default-bucket-only reads.
  const onShellEvent = (event: { location?: LocationRef; data?: unknown }) => {
    registerLocation(event?.location)
    const key = event?.location ? bucketKey(event.location) : ""
    bucketDirty.set(key, (bucketDirty.get(key) ?? 0) + 1)
    const created = (event?.data as { info?: ShellList[number] } | undefined)?.info
    if (created?.id) {
      setShellMap((previous) => {
        const next = new Map(previous)
        next.set(created.id, { info: created, bucket: key })
        return next
      })
      return
    }
    const id = (event?.data as { id?: string } | undefined)?.id
    if (!id) return
    setShellMap((previous) => {
      if (!previous.has(id)) return previous
      const next = new Map(previous)
      next.delete(id)
      return next
    })
  }
  for (const type of ["shell.created", "shell.exited", "shell.deleted"] as const) {
    void (data.on as (t: string, h: (event: { location?: LocationRef; data?: unknown }) => void) => () => void)(
      type,
      onShellEvent,
    )
  }

  // Seed with the default location; sessions and events grow the set. Both
  // run at store creation — never in onMount (never fires for slotted plugins).
  try {
    registerLocation((data.location as { default?: () => LocationRef } | undefined)?.default?.())
  } catch {
    /* default location unavailable — events and the session scan still seed */
  }

  // Sessions carry their location; this also covers shells that were already
  // running elsewhere before this plugin loaded (no event will ever fire).
  const scanSessionLocations = () => {
    try {
      for (const session of data.session.list() ?? []) registerLocation((session as { location?: LocationRef }).location)
    } catch {
      /* a failed read keeps the current location set */
    }
  }

  // Running shells = the registry values, order-stable for <For>.
  const shells = createMemo<ShellList>(() =>
    [...shellMap().values()]
      .map((entry) => entry.info)
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  )

  // Fallback for when the sidebar never mounts (narrow terminal suppresses
  // it, so track() never fires): pull sessions over HTTP and hydrate every
  // family that has children, repeating until a sidebar takes over.
  const fallbackHydrate = async () => {
    try {
      const sessions: SessionList = (await context.client.session.list()) ?? []
      const roots = new Set<string>()
      for (const session of sessions) {
        if (session.parentID) roots.add(session.parentID)
      }
      for (const root of roots) hydrateRoot(root)
      // Seed the shell channel's bucket set with every location this server
      // is working in (worktrees, other project directories).
      for (const session of sessions) registerLocation((session as { location?: LocationRef }).location)
      // Footer-only mode has no tracked session — seed the language from the
      // majority of root-session titles so badges/notifications localize too.
      if (!ENV_LANG && !activeSession()) {
        const votes = new Map<Lang, number>()
        for (const session of sessions) {
          if (session.parentID || !session.title) continue
          const detected = detectLang(session.title)
          votes.set(detected, (votes.get(detected) ?? 0) + 1)
        }
        if (votes.size > 0) {
          const [best] = [...votes.entries()].sort((a, b) => b[1] - a[1])
          setFallbackLang(best[0])
        }
      }
    } catch {
      /* best effort — the poll retries */
    }
  }
  void fallbackHydrate()
  const fallbackTimer = setInterval(() => {
    if (activeSession()) {
      clearInterval(fallbackTimer)
      return
    }
    void fallbackHydrate()
  }, FALLBACK_POLL_MS)

  // ---- persistent terminals for the active session (not in the reactive store) ----
  const [terminals, setTerminals] = createSignal<PtyInfo[]>([])
  let termReq = 0
  const refreshTerminals = async () => {
    const id = activeSession()
    if (!id) return
    const req = ++termReq
    try {
      const list = (await context.client.experimental.persistentPty.list({ sessionID: id })) ?? []
      if (req === termReq) setTerminals(list)
    } catch {
      // Keep the previous list on failure: a transient error must not read as
      // "terminal closed" (false completion). Empty lists arrive as [] on
      // success, so this never masks real closes.
    }
  }
  createEffect(() => {
    if (activeSession()) void refreshTerminals()
  })
  // pty lifecycle events (names not in the typed union yet; runtime subscription works).
  // Subscribed for the lifetime of the store — NOT via onCleanup, which would
  // unhook whenever a badge instance unmounts (a tab-switch data-loss vector).
  try {
    for (const type of ["persistent-pty.added", "persistent-pty.removed"] as const) {
      void (data.on as (t: string, h: () => void) => () => void)(type, () => void refreshTerminals())
    }
  } catch {
    /* terminal events unavailable; refresh on remount still covers most changes */
  }

  // ---- reconnect self-heal (v1.1.2; v1.3 extends it to every bucket) ----
  // Events lost in a disconnect gap are never replayed and the host's
  // server.connected handler re-pulls sessions but never shells, so take
  // ownership: reconcile every known location bucket over HTTP, and let the
  // session list reveal locations not seen yet.
  const resyncShells = () => {
    probe("resync shells")
    reconcileAll()
    scanSessionLocations()
    void refreshTerminals()
  }
  const resyncAll = () => {
    probe("resync all (server.connected)")
    resyncShells()
    for (const root of hydratedRoots) void data.session.sync(root, { children: true }).catch(() => undefined)
    void fallbackHydrate()
    void syncJobs()
    void refreshStats(true)
    void refreshQuota(true)
    void refreshGit(true)
  }
  try {
    void (data.on as (t: string, h: () => void) => () => void)("server.connected", resyncAll)
  } catch {
    /* reconnect events unavailable; the tick below still heals every bucket */
  }
  // Belt-and-braces tick: every shell bucket + session-discovered locations +
  // terminals + already-hydrated root families. Root families matter here:
  // subagent events lost in a disconnect gap have NO other fallback if the
  // server.connected handler above ever fails to fire. fallbackHydrate (full
  // session scan) stays out of the steady-state tick.
  setInterval(() => {
    resyncShells()
    for (const root of hydratedRoots) void data.session.sync(root, { children: true }).catch(() => undefined)
  }, RESYNC_MS)

  // ---- background subagent jobs (issue #1) ----
  // Kept separate from the reactive session list: a background job can finish
  // while the TUI is disconnected or before its child session is loaded. On
  // 2.3.0 the normal completion is detected by a running generation vanishing
  // (the host deletes the durable row when the report is admitted); a completed
  // row that survives is a delivery-stuck report. Foreground subagents remain
  // covered by the session diffs below.
  const [jobs, setJobs] = createSignal<JobInfo[]>([])
  // Only running jobs need display dedupe: a completed-but-undelivered row must
  // not hide a direct follow-up typed into that child tab.
  const jobChildren = createMemo(
    () =>
      new Set(
        jobs()
          .filter((job) => job.status === "running")
          .flatMap((job) => (job.childSessionID ? [job.childSessionID] : [])),
      ),
  )
  // Child sessions recently covered by the job channel must not be announced a
  // second time by the session-list diff below. Time-bounded, so a direct
  // follow-up typed into that child tab later is ordinary foreground work.
  const jobChildHistory = new Map<string, number>()

  // ---- running subagents: child sessions whose runner is active ----
  let lastAgents: SessionList = []
  const agents = createMemo(() => {
    try {
      const inJob = jobChildren()
      const list = (data.session.list() ?? []).filter(
        (session) =>
          session.parentID !== undefined &&
          data.session.status(session.id) === "running" &&
          !inJob.has(session.id),
      )
      lastAgents = list
      return list
    } catch {
      return lastAgents
    }
  })

  // ---- v1.2 channel 4: busy root sessions (the main conversation itself
  // running — the blind spot of the other three channels when a foreground
  // tool/MCP call hangs with no shell, subagent, or terminal attached). Sticky
  // last-good like every other read. ----
  let lastRoots: SessionList = []
  const roots = createMemo(() => {
    try {
      const list = (data.session.list() ?? []).filter(
        (session) => session.parentID === undefined && data.session.status(session.id) === "running",
      )
      lastRoots = list
      return list
    } catch {
      return lastRoots
    }
  })

  // Family root of the tab the sidebar is showing (a child session's input
  // resolves upward). Its busy row renders dim and stays out of the completion
  // trail: the user is watching that conversation answer live.
  const activeRoot = createMemo<string | undefined>(() => {
    const id = activeSession()
    if (!id) return undefined
    try {
      return data.session.get(id)?.parentID ?? id
    } catch {
      return id
    }
  })

  // ---- usage statusline state -------------------------------------------------
  // Preferences are durable; a failed storage read degrades to in-memory state
  // instead of breaking the whole plugin.
  let prefsStore: any
  let setPrefsStore: ((mutation: (draft: StatusPrefs) => void) => Promise<void>) | undefined
  const [fallbackPrefs, setFallbackPrefs] = createSignal<StatusPrefs>(STATUS_DEFAULTS)
  try {
    const [stored, setter] = context.storage.store<StatusPrefs>("statusline", { initial: STATUS_DEFAULTS })
    prefsStore = stored
    setPrefsStore = setter
  } catch {
    /* default prefs */
  }
  const prefs = (): StatusPrefs => (prefsStore ?? fallbackPrefs()) as StatusPrefs
  const pref = (key: keyof StatusPrefs): boolean => Boolean(prefs()[key] ?? STATUS_DEFAULTS[key])
  const setPref = async (key: keyof StatusPrefs, value: boolean): Promise<boolean> => {
    try {
      if (setPrefsStore) await setPrefsStore((draft) => { draft[key] = value })
      else setFallbackPrefs((previous) => ({ ...previous, [key]: value }))
    } catch {
      return false
    }
    probe(`pref ${key}=${value}`)
    if (value && (key === "quota" || key === "footer")) void refreshQuota(true)
    return true
  }

  // Completed background jobs are a durable "unread inbox": the server keeps
  // returning them until its own notification is consumed, and the user's ack
  // is stored locally so a replay never re-notifies.
  type UnackedState = { items: UnackedJob[]; acked: Record<string, number> }
  const UNACKED_INITIAL: UnackedState = { items: [], acked: {} }
  let unackedStore: any
  let setUnackedStore: ((mutation: (draft: UnackedState) => void) => Promise<void>) | undefined
  const [fallbackUnacked, setFallbackUnacked] = createSignal<UnackedState>(UNACKED_INITIAL)
  try {
    const [stored, setter] = context.storage.store<UnackedState>("unacked", { initial: UNACKED_INITIAL })
    unackedStore = stored
    setUnackedStore = setter
  } catch {
    /* in-memory ledger */
  }
  const unackedState = (): UnackedState => {
    const raw: any = unackedStore ?? fallbackUnacked()
    return {
      items: Array.isArray(raw?.items) ? raw.items : [],
      acked: raw?.acked && typeof raw.acked === "object" ? raw.acked : {},
    }
  }
  const unacked = createMemo<UnackedJob[]>(() => [...unackedState().items])
  const unackedCount = createMemo(() => unacked().length)
  const mutateUnacked = (mutation: (draft: UnackedState) => void) => {
    try {
      if (setUnackedStore) {
        void setUnackedStore((draft) => {
          if (!Array.isArray(draft.items)) draft.items = []
          if (!draft.acked || typeof draft.acked !== "object") draft.acked = {}
          mutation(draft)
        })
        return
      }
    } catch {
      /* fall through to the in-memory copy */
    }
    setFallbackUnacked((previous) => {
      const draft: UnackedState = { items: [...previous.items], acked: { ...previous.acked } }
      mutation(draft)
      return draft
    })
  }
  const ackJob = (key: string) => {
    mutateUnacked((draft) => {
      draft.items = draft.items.filter((item) => item.key !== key)
      draft.acked[key] = Date.now()
    })
    probe(`job ack ${key}`)
  }
  const ackAll = () => {
    mutateUnacked((draft) => {
      for (const item of draft.items) draft.acked[item.key] = Date.now()
      draft.items = []
    })
    probe("job ack all")
  }
  const addUnacked = (job: JobInfo) => {
    const key = jobKey(job)
    const gen = jobGenKey(job)
    if (unackedState().acked[key]) return
    // The same generation can be observed through both completion paths; dedupe
    // by generation because their ledger keys use different timestamps.
    if (unacked().some((item) => item.key === key || item.gen === gen)) return
    const fallback = `${pack().agent} ${short(job.childSessionID ?? job.id)}`
    const item: UnackedJob = {
      key,
      gen,
      id: String(job.id),
      childSessionID: job.childSessionID,
      parentSessionID: job.sessionID,
      label: jobLabel(job, fallback),
      status: job.status,
      at: job.time?.completed ?? job.time?.started ?? Date.now(),
      agent: job.agent,
    }
    mutateUnacked((draft) => {
      draft.items = [item, ...draft.items.filter((entry) => entry.key !== key)].slice(0, 20)
      const cutoff = Date.now() - 30 * 86_400_000
      for (const [id, at] of Object.entries(draft.acked)) if (at < cutoff) delete draft.acked[id]
    })
  }

  const [todayStats, setTodayStats] = createSignal<DailyStats>()
  const [monthStats, setMonthStats] = createSignal<DailyStats>()
  const [git, setGit] = createSignal<GitStats>()
  const [quota, setQuota] = createSignal<QuotaState>({
    errors: [],
    status: { deepseek: "none", zhipu: "none", minimax: "none", minimaxPayg: "none" },
  })

  // ---- live model + effort per session (v1.9) ----
  // `session.step.started` fires when a step begins and carries the agent and
  // the resolved model reference (providerID / id / variant = effort), so the
  // main session and every subagent can be labeled while they still run — no
  // need to open a tab or wait for completion. `session.model.selected` and
  // `session.agent.selected` keep the label in sync after a switch.
  type ModelSnapshot = { readonly ref?: ModelRefLike; readonly agent?: string; readonly at: number }
  const [sessionModels, setSessionModels] = createSignal<ReadonlyMap<string, ModelSnapshot>>(new Map())
  // Every event carries a fresh object, so compare by value: an unchanged model
  // across steps must not invalidate the map (and every row) on each step.
  const sameRef = (a?: ModelRefLike, b?: ModelRefLike): boolean =>
    a === b ||
    (!!a && !!b && a.providerID === b.providerID && a.id === b.id && a.variant === b.variant)
  const rememberModel = (sessionID: string, patch: { ref?: ModelRefLike; agent?: string }) => {
    if (!active() || !sessionID) return
    const previous = sessionModels()
    const old = previous.get(sessionID)
    const nextRef = patch.ref ?? old?.ref
    const nextAgent = patch.agent ?? old?.agent
    if (old && sameRef(old.ref, nextRef) && old.agent === nextAgent) return
    const next = new Map(previous)
    // Re-insert so the oldest entries are evicted first.
    next.delete(sessionID)
    next.set(sessionID, { ref: nextRef, agent: nextAgent, at: Date.now() })
    if (next.size > 400) for (const key of [...next.keys()].slice(0, 100)) next.delete(key)
    setSessionModels(next)
    // Runtime criterion for the model channel: the first resolved model per
    // session lands in the probe file (once per session, not per step).
    if (!old?.ref && nextRef) {
      probe(`model event session=${sessionID} ${String(nextRef.providerID ?? "?")}/${String(nextRef.id ?? "?")}#${nextRef.variant ?? "-"}`)
    }
  }
  try {
    const onModelEvent = data.on as (type: string, handler: (event: any) => void) => () => void
    onModelEvent("session.step.started", (event) => {
      const payload = event?.data
      if (!payload?.sessionID) return
      rememberModel(String(payload.sessionID), {
        ...(payload.model ? { ref: payload.model as ModelRefLike } : {}),
        ...(payload.agent ? { agent: String(payload.agent) } : {}),
      })
    })
    onModelEvent("session.model.selected", (event) => {
      const payload = event?.data
      if (!payload?.sessionID || !payload?.model) return
      rememberModel(String(payload.sessionID), { ref: payload.model as ModelRefLike })
    })
    onModelEvent("session.agent.selected", (event) => {
      const payload = event?.data
      if (!payload?.sessionID || !payload.agent) return
      rememberModel(String(payload.sessionID), { agent: String(payload.agent) })
    })
    probe("model events subscribed")
  } catch (error) {
    // Live model events unavailable on this host: the fallback chain
    // (session.model / agent default) still applies, and the probe records why.
    probe(`model events fail ${String((error as any)?.message ?? error)}`)
  }

  type ModelInfo = { readonly ref: ModelRefLike; readonly agent?: string; readonly fallbackVariant?: string }
  // Event snapshot first, then the session's own model/agent, then the agent's
  // configured default model. The provider default effort comes from the model
  // catalog (`experimental.defaultVariant`) so an omitted variant still shows
  // the effort that will actually be used.
  const modelInfoFor = (sessionID: string | undefined): ModelInfo | undefined => {
    if (!sessionID) return undefined
    const snapshot = sessionModels().get(sessionID)
    let session: any
    try {
      session = data.session.get(sessionID)
    } catch {
      /* fall back to the event snapshot */
    }
    let ref = snapshot?.ref ?? (session?.model as ModelRefLike | undefined)
    const agent = snapshot?.agent ?? (session?.agent ? String(session.agent) : undefined)
    const location = session?.location
    if (!ref && agent) {
      try {
        const agents = (data.location as any).agent?.list?.(location) ?? []
        // `agent` in events may be the id or the display name; match both.
        const info = agents.find((entry: any) => entry?.id === agent || entry?.name === agent)
        ref = (info?.model ?? info?.agent?.model) as ModelRefLike | undefined
      } catch {
        /* agent defaults unavailable */
      }
    }
    if (!ref || !String(ref.id ?? "").trim()) return undefined
    let fallbackVariant: string | undefined
    try {
      const models = data.location.model.list(location) ?? []
      const wanted = String(ref.id ?? "")
      const info = models.find((entry: any) => {
        if (entry?.providerID !== ref?.providerID) return false
        return entry?.id === wanted || entry?.modelID === wanted
      })
      const variant = info?.experimental?.defaultVariant
      if (typeof variant === "string" && variant.trim() !== "") fallbackVariant = variant
    } catch {
      /* default effort unavailable */
    }
    return { ref, agent, fallbackVariant }
  }
  const modelTagFor = (sessionID: string | undefined): string | undefined => {
    const info = modelInfoFor(sessionID)
    if (!info) return undefined
    return modelTag(info.ref, { fallbackVariant: info.fallbackVariant, lang: lang() })
  }
  const modelLineFor = (sessionID: string | undefined): string | undefined => {
    const info = modelInfoFor(sessionID)
    if (!info) return undefined
    return modelLine(info.ref, { fallbackVariant: info.fallbackVariant, lang: lang() })
  }
  const modelFullFor = (sessionID: string | undefined, agentHint?: string): string | undefined => {
    const info = modelInfoFor(sessionID)
    if (!info) return undefined
    return modelFull(info.ref, info.agent ?? agentHint)
  }
  const activeModelTag = createMemo(() => modelTagFor(activeSession()))

  let lastContext: { id: string; value: ContextUsage } | undefined
  const contextInfo = createMemo<ContextUsage | undefined>(() => {
    const id = activeSession()
    if (!id) return undefined
    try {
      const session = data.session.get(id)
      if (!session) return undefined
      const models = data.location.model.list((session as any).location) ?? []
      const value = contextUsage(
        data.session.message.list(id) ?? [],
        models,
        (session as any).revert?.messageID,
      )
      if (value) lastContext = { id, value }
      return value ?? (lastContext?.id === id ? lastContext.value : undefined)
    } catch {
      return lastContext?.id === id ? lastContext.value : undefined
    }
  })

  const sessionUsage = createMemo<{ tokens: number; cost: number; subagents: number } | undefined>(() => {
    const id = activeSession()
    if (!id) return undefined
    try {
      const info = data.session.get(id)
      if (!info) return undefined
      const ids = info.parentID
        ? [id]
        : [...new Set([id, ...data.session.family(id)])]
      let tokens = 0
      let subagents = 0
      for (const sessionID of ids) {
        const session = data.session.get(sessionID)
        if (!session) continue
        tokens += tokensTotal((session as any).tokens)
        // The badge is live: only children currently running. Tokens/cost stay cumulative.
        if (sessionID !== id && data.session.status(sessionID) === "running") subagents++
      }
      let cost = 0
      try {
        cost = Number(data.session.cost(id)) || 0
      } catch {
        /* keep zero */
      }
      return { tokens, cost, subagents }
    } catch {
      return undefined
    }
  })

  let statsReq = 0
  let statsAt = 0
  let monthReq = 0
  let monthAt = 0
  async function refreshStats(force = false) {
    if (!force && Date.now() - statsAt < STATS_POLL_MS) return
    const req = ++statsReq
    try {
      const raw = await (context.client as any).experimental.session.stats({
        from: startOfToday(),
        to: Date.now(),
        timezone: localTimezone(),
        tools: "none",
      })
      if (req !== statsReq) return
      setTodayStats(dailyStats(raw))
      statsAt = Date.now()
      probe(`stats today cost=${raw?.cost ?? "?"}`)
    } catch {
      probe("stats today fail")
    }
  }
  async function refreshMonthStats(force = false) {
    if (!force && Date.now() - monthAt < STATS_POLL_MS) return
    const req = ++monthReq
    try {
      const raw = await (context.client as any).experimental.session.stats({
        from: startOfMonth(),
        to: Date.now(),
        timezone: localTimezone(),
        tools: "none",
      })
      if (req !== monthReq) return
      setMonthStats(dailyStats(raw))
      monthAt = Date.now()
      probe(`stats month cost=${raw?.cost ?? "?"}`)
    } catch {
      probe("stats month fail")
    }
  }

  let gitReq = 0
  let gitAt = 0
  async function refreshGit(force = false) {
    const id = activeSession()
    if (!id) return
    if (!force && Date.now() - gitAt < GIT_POLL_MS) return
    let location: any
    try {
      location = (data.session.get(id) as any)?.location ?? (data.location as any).default?.()
      if (!location) return
      void (data.location as any).vcs?.sync?.(location)
    } catch {
      return
    }
    const req = ++gitReq
    try {
      const response = await (context.client as any).vcs.status({ location })
      if (req !== gitReq) return
      let branch: string | undefined
      try {
        branch = (data.location as any).vcs?.info?.(location)?.branch?.current
      } catch {
        /* branch is optional */
      }
      setGit(gitStats(response?.data, branch))
      gitAt = Date.now()
      probe(`git files=${response?.data?.length ?? 0}`)
    } catch {
      probe("git fail")
    }
  }

  let quotaReq = 0
  let quotaAt = 0
  async function refreshQuota(force = false) {
    if (!force && !pref("quota") && !pref("footer")) return
    if (!force && Date.now() - quotaAt < QUOTA_TTL_MS) return
    const req = ++quotaReq
    try {
      const keys = await readProviderKeys(context.client)
      const fresh = await fetchQuota(keys)
      if (req !== quotaReq) return
      setQuota((previous) => mergeQuota(previous, fresh))
      quotaAt = Date.now()
      probe(
        `quota ds=${fresh.status.deepseek} glm=${fresh.status.zhipu} mm=${fresh.status.minimax} mmPayg=${fresh.status.minimaxPayg} mmHost=${new URL(minimaxUrl()).host} errors=${fresh.errors.join(";") || "-"}`,
      )
    } catch (error) {
      probe(`quota fail ${String(error)}`)
    }
  }

  // One item builder for the running row and the completed trail, so a background
  // generation never shows up twice under two different ids.
  const jobTaskItem = (job: JobInfo): TaskItem => {
    const p = pack()
    const desc = describeAgent(job.description ?? job.title, `${p.agent} ${short(job.childSessionID ?? job.id)}`)
    const model = job.childSessionID ? modelLineFor(job.childSessionID) : undefined
    const full = job.childSessionID ? modelFullFor(job.childSessionID, job.agent) : undefined
    return {
      kind: "agent" as const,
      id: job.childSessionID ?? `job:${job.id}`,
      icon: desc.icon,
      label: desc.label,
      detail: job.childSessionID,
      ...(model ? { model } : {}),
      ...(full ? { full } : {}),
    }
  }

  const activeJobs = createMemo<TaskItem[]>(() =>
    jobs()
      .filter((job) => job.status === "running")
      .map((job) => jobTaskItem(job)),
  )

  // ---- coalesced completion notifications ----
  // The host shows attention popups one at a time; several subagents finishing
  // together would otherwise queue for minutes. Merge a short window into one
  // popup, and only pop it while the TUI is blurred: a focused user already has
  // the trail and the footer badge.
  const pendingNotify = new Map<string, TaskItem>()
  let notifyTimer: ReturnType<typeof setTimeout> | undefined
  function flushNotify() {
    notifyTimer = undefined
    const items = [...pendingNotify.values()]
    pendingNotify.clear()
    if (items.length === 0 || !active()) return
    const p = pack()
    const agents = items.filter((item) => item.kind === "agent")
    const roots = items.filter((item) => item.kind === "root")
    const shells = items.filter((item) => item.kind === "shell" || item.kind === "terminal")
    const parts: string[] = []
    if (agents.length) {
      parts.push(agents.length === 1 ? p.notifyDone(agents[0].label) : p.notifyAgents(agents.length))
    }
    if (roots.length) {
      parts.push(roots.length === 1 ? p.notifyDone(roots[0].label) : p.notifyRoots(roots.length))
    }
    if (shells.length) {
      parts.push(shells.length === 1 ? p.notifyDone(shells[0].label) : p.notifyShells(shells.length))
    }
    if (parts.length === 0) return
    try {
      const result = context.attention.notify({
        message: parts.join(p.notifyJoin),
        // The built-in notifications plugin already plays subagent/root
        // completion sounds; shell and terminal completions are only covered
        // here, so keep at most one sound per wave.
        notification: { when: "blurred" },
        sound: shells.length ? { name: "done" } : false,
      })
      void Promise.resolve(result)
        .then((value: any) =>
          probe(`notify send n=${items.length} ok=${value?.ok} skipped=${value?.skipped ?? "-"}`),
        )
        .catch((error) => probe(`notify send fail: ${String(error)}`))
    } catch (error) {
      probe(`notify send fail: ${String(error)}`)
    }
  }
  function queueNotify(item: TaskItem) {
    if (!active() || !notifyEnabled()) return
    if (item.kind === "root" && !notifyRootEnabled()) return
    pendingNotify.set(item.id, item)
    if (notifyTimer) return
    notifyTimer = setTimeout(flushNotify, NOTIFY_WINDOW_MS)
    ;(notifyTimer as any).unref?.()
  }

  const notifiedJobs = new Set<string>()
  function notifyJob(job: JobInfo) {
    const key = jobGenKey(job)
    if (notifiedJobs.has(key)) return
    notifiedJobs.add(key)
    if (notifiedJobs.size > 500) {
      for (const old of [...notifiedJobs].slice(0, 200)) notifiedJobs.delete(old)
    }
    queueNotify(jobTaskItem(job))
  }

  // Both completion paths (a completed row seen, a running row vanished) settle a
  // generation at most once. On 2.3.0 the report is admitted into the parent inbox
  // and the durable row deleted within milliseconds, so "running vanished" is the
  // normal signal; a completed row only survives when delivery is stuck.
  const settledGens = new Set<string>()
  function settleJob(job: JobInfo) {
    if (!active()) return
    const gen = jobGenKey(job)
    if (settledGens.has(gen)) return
    settledGens.add(gen)
    if (settledGens.size > 500) {
      for (const key of [...settledGens].slice(0, 200)) settledGens.delete(key)
    }
    // silent: this channel sends the forced notification itself; the trail entry
    // must not ring a second time through the generic completed effect.
    remember(jobTaskItem(job), true)
    notifyJob(job)
    probe(`job settle ${gen}`)
  }

  let jobReq = 0
  let jobsPrimed = false
  let lastJobs: JobInfo[] = []
  async function syncJobs() {
    if (!active()) return
    const req = ++jobReq
    try {
      const raw = await (context.client as any).experimental.job.list({ kind: "subagent" })
      if (req !== jobReq) return
      const list: JobInfo[] = Array.isArray(raw) ? raw : []
      const previous = lastJobs
      // One session id can carry several generations (old completed row still
      // undelivered + a resumed running entry), so key snapshots by generation.
      const previousByGen = new Map(previous.map((job) => [jobGenKey(job), job]))
      const currentByGen = new Map(list.map((job) => [jobGenKey(job), job]))
      lastJobs = list
      const historyAt = Date.now()
      for (const job of list) if (job.childSessionID) jobChildHistory.set(job.childSessionID, historyAt)
      if (jobChildHistory.size > 500) {
        for (const [id, at] of jobChildHistory) if (historyAt - at >= JOB_HISTORY_MS) jobChildHistory.delete(id)
        for (const id of [...jobChildHistory.keys()].slice(0, 200)) jobChildHistory.delete(id)
      }
      setJobs(list)
      const primed = jobsPrimed
      // 2.3.0 background subagents report to the parent as soon as they idle and the
      // host deletes the durable row right after admission. Detect that normal
      // completion by diffing running generations: an entry that was running and is
      // absent from the current snapshot (or replaced by a newer generation) ended.
      if (primed) {
        for (const [gen, old] of previousByGen) {
          if (old.status !== "running" || currentByGen.has(gen)) continue
          settleJob(old)
        }
      }
      for (const job of list) {
        if (job.status === "running") continue
        // Completed-but-unconsumed rows are delivery-stuck reports: keep them in
        // the durable ledger until the user acknowledges them.
        addUnacked(job)
        const gen = jobGenKey(job)
        const wasRunning = previousByGen.get(gen)?.status === "running"
        const known = previousByGen.has(gen)
        const recent = (job.time?.completed ?? 0) > Date.now() - 5 * 60_000
        if (primed && (wasRunning || (!known && recent))) settleJob(job)
      }
      jobsPrimed = true
      probe(`jobs ${list.length} running=${list.filter((job) => job.status === "running").length}`)
    } catch {
      probe("jobs fail")
    }
  }

  function openJob(item: UnackedJob | undefined) {
    if (!item?.childSessionID) return
    try {
      context.ui.router.navigate({ type: "session", sessionID: item.childSessionID })
    } catch {
      /* navigation is optional */
    }
  }

  async function showCompleted() {
    const p = pack()
    const items = unacked()
    if (items.length === 0) {
      context.ui.toast.show({ message: p.status.none })
      return
    }
    try {
      const selected = await context.ui.dialog.select<string>({
        title: `${p.status.unackedTitle} (${items.length})`,
        options: items.map((item) => ({
          title: `${jobIcon(item.status)} ${item.label}`,
          value: item.key,
          description: `${item.status} · ${new Date(item.at).toLocaleString()} · ${item.childSessionID ?? "-"}`,
          footer: item.agent,
        })),
        actions: [
          {
            bind: "m",
            title: p.status.ack,
            selection: "required",
            onTrigger: (key) => {
              ackJob(key)
              context.ui.dialog.clear()
              context.ui.toast.show({ message: p.status.ack })
            },
          },
          {
            bind: "o",
            title: p.status.open,
            selection: "required",
            onTrigger: (key) => {
              context.ui.dialog.clear()
              openJob(items.find((item) => item.key === key))
            },
          },
          {
            bind: "a",
            title: p.status.ackAll,
            selection: "none",
            onTrigger: () => {
              ackAll()
              context.ui.dialog.clear()
            },
          },
        ],
      })
      if (selected) openJob(items.find((item) => item.key === selected))
    } catch {
      /* dialog unavailable */
    }
  }

  function refreshAll() {
    void syncJobs()
    void refreshStats(true)
    void refreshMonthStats(true)
    void refreshQuota(true)
    void refreshGit(true)
  }

  async function showSettings() {
    const p = pack()
    const labels: Array<[keyof StatusPrefs, string, string]> = [
      ["context", p.status.context, "Context % / tokens / limit"],
      ["session", p.status.session, "Session tokens + cost"],
      ["today", p.status.today, "All sessions today"],
      ["model", p.status.model, "Live model + effort of the active session"],
      ["quota", p.status.quota, "Plans: GLM / MiniMax M Plan windows · Pay-as-you-go: DeepSeek / MiniMax balances"],
      ["git", p.status.git, "Branch + working tree stats"],
      ["footer", "Footer", "Compact footer fallback"],
    ]
    // The dialog's options are a snapshot. Keep a local draft so the check marks
    // stay in sync with the user's selection while persistence settles.
    const draft: StatusPrefs = { ...prefs() }
    for (;;) {
      try {
        const selected = await context.ui.dialog.select<keyof StatusPrefs | "refresh">({
          title: p.status.settingsTitle,
          options: [
            ...labels.map(([key, label, description]) => ({
              title: `${draft[key] ? "✅" : "⬜"} ${label}`,
              value: key,
              description,
            })),
            { title: `🔄 ${p.status.refresh}`, value: "refresh" as const },
          ],
          actions: [
            {
              bind: "r",
              title: p.status.refresh,
              selection: "none",
              onTrigger: refreshAll,
            },
          ],
        })
        if (!selected) return
        if (selected === "refresh") {
          refreshAll()
          continue
        }
        const next = !draft[selected]
        draft[selected] = next
        if (!(await setPref(selected, next))) draft[selected] = !next
      } catch {
        return
      }
    }
  }

  async function showQuota() {
    const p = pack()
    await Promise.allSettled([refreshQuota(true), refreshMonthStats(true), refreshStats(true), refreshFx()])
    const lines: string[] = []
    const q = quota()
    // Two groups: subscription windows (what is left of a plan) and
    // pay-as-you-go wallets (real money). One provider per line so adding a
    // provider never crowds a row.
    const planLines: string[] = []
    if (q.zhipuFive) planLines.push(`${q.zhipuFive.short}\n  ${q.zhipuFive.detail}`)
    if (q.zhipuWeek) planLines.push(`${q.zhipuWeek.short}\n  ${q.zhipuWeek.detail}`)
    // Same rule as the sidebar (`usedMinimaxFive`): the 5-hour window is listed
    // only once something has actually used it (M4 spends the weekly window
    // only), so an untouched window does not clutter the dialog.
    const mmFive = usedMinimaxFive(q.minimaxFive)
    if (mmFive) planLines.push(`${mmFive.short}\n  ${mmFive.detail}`)
    if (q.minimaxWeek) planLines.push(`${q.minimaxWeek.short}\n  ${q.minimaxWeek.detail}`)
    const walletLines: string[] = []
    if (q.deepseek) walletLines.push(`${q.deepseek.short}\n  ${q.deepseek.detail}`)
    if (q.minimaxBalance) walletLines.push(`${q.minimaxBalance.short}\n  ${q.minimaxBalance.detail}`)
    if (planLines.length > 0) lines.push(`${p.status.plansTitle}:`, ...planLines)
    if (walletLines.length > 0) lines.push(`${p.status.paygTitle}:`, ...walletLines)
    const noLines = !q.deepseek && !q.zhipuFive && !q.zhipuWeek && !q.minimaxFive && !q.minimaxWeek && !q.minimaxBalance
    // A provider that is gone (expired / cancelled / key rejected) stays silent:
    // "no credentials found" would misdescribe it. A key hidden by hand is
    // silent too, but only when nothing else is left to look for, so a provider
    // that was never configured still gets its hint.
    const hidden = hiddenProviders()
    const keys = await readProviderKeys(context.client).catch(() => undefined)
    const configured = ([
      ["deepseek", Boolean(keys?.deepseek)],
      ["zhipu", Boolean(keys?.zhipu)],
      ["minimax", Boolean(keys?.minimax)],
      ["minimaxPayg", Boolean(keys?.minimaxPayg)],
    ] as const)
      .filter(([, present]) => present)
      .map(([name]) => name)
    const silent =
      Object.values(q.status ?? {}).some((value) => value === "gone") ||
      (keys !== undefined && configured.length > 0 && configured.every((name) => hidden.has(name)))
    if (noLines && !silent) lines.push(p.status.noQuota)

    // Totals stay on the catalog price. "In plan" is only claimed when the
    // subscription endpoint actually answered, and only for the plan provider:
    // pay-as-you-go spend is real money and gets its own line.
    const mmPlan = Boolean(q.minimaxFive || q.minimaxWeek)
    const today = todayStats()
    if (today) {
      lines.push(
        `\n${p.status.today}: ${moneyBoth(today.cost)} · ${formatTokens(today.tokens)} tok · ${today.prompts} prompts`,
      )
      const dsCost = providerCost(today, /deepseek/i)
      const glmCost = providerCost(today, /zhipu|zai|bigmodel/i)
      const mm = minimaxCostSplit(today)
      const split: string[] = []
      if (dsCost) split.push(`DeepSeek ${money(dsCost)}`)
      if (glmCost) split.push(`GLM ${money(glmCost)}`)
      // Only claim "in subscription" while the plan endpoint actually answers;
      // otherwise show the plan provider's spend neutrally instead of
      // mislabeling real money as included.
      if (mm.plan) split.push(mmPlan ? `MiniMax ${money(mm.plan)}（${p.status.inPlan}）` : `MiniMax ${money(mm.plan)}`)
      if (mm.payg) split.push(`MiniMax ${p.status.paygShort} ${money(mm.payg)}`)
      if (split.length > 0) lines.push(`  ${split.join(" · ")}`)
    }
    const month = monthStats()
    if (month) {
      const mmMonth = minimaxCostSplit(month)
      lines.push(
        `${p.status.quota} ${new Date().getMonth() + 1}月: ${moneyBoth(month.cost)} · ${formatTokens(month.tokens)} tok${mmMonth.plan && mmPlan ? p.status.inPlanMonth(money(mmMonth.plan)) : ""}`,
      )
    }
    if (mmPlan) lines.push(p.status.mPlanNote)
    if (currency() === "CNY") lines.push(`≈ 1 USD = ${fxRate().toFixed(2)} CNY · ${fxNote()}`)
    const ctx = contextInfo()
    if (ctx) {
      lines.push(
        `\n${p.status.context}: ${formatPercent(ctx.percent)} · ${formatTokens(ctx.tokens)}${ctx.limit ? ` / ${formatTokens(ctx.limit)}` : ""}${ctx.model ? ` · ${ctx.model}` : ""}`,
      )
    }
    const currentModel = activeModelTag()
    if (currentModel) lines.push(`${p.status.model}: ${currentModel}`)
    const usage = sessionUsage()
    if (usage) lines.push(`${p.status.session}: ${moneyBoth(usage.cost)} · ${formatTokens(usage.tokens)} tok`)
    const repository = git()
    if (repository) {
      lines.push(
        `${p.status.git}: ${repository.branch ?? "?"} · ${repository.files} files · +${repository.additions} -${repository.deletions}`,
      )
    }
    if (q.at) lines.push(`\nquota ${ageText(q.at)} ago`)
    try {
      await context.ui.dialog.alert({ title: p.status.quotaTitle, message: lines.join("\n") })
    } catch {
      /* dialog unavailable */
    }
  }

  // Hydrate the usage data the moment a sidebar/footer tracks a session. The
  // message sync is essential: the data layer only keeps the latest page, and
  // without it a fresh tab has no assistant usage to derive context from.
  const syncedModels = new Set<string>()
  createEffect(() => {
    const id = activeSession()
    if (!id) return
    try {
      const session = data.session.get(id)
      if (!session) return
      void data.session.message.sync(id).catch(() => undefined)
      const location = (session as any).location
      const key = JSON.stringify(location ?? null)
      if (!syncedModels.has(key)) {
        syncedModels.add(key)
        try {
          const pending = (data.location as any).model?.sync?.(location)
          if (pending && typeof pending.catch === "function") void pending.catch(() => undefined)
        } catch {
          /* model limits unavailable */
        }
        try {
          // Agent defaults (their configured model) back the model label when a
          // session has not started a step yet.
          const pendingAgents = (data.location as any).agent?.sync?.(location)
          if (pendingAgents && typeof pendingAgents.catch === "function") void pendingAgents.catch(() => undefined)
        } catch {
          /* agent list unavailable */
        }
      }
      setGit(undefined)
    } catch {
      /* best effort */
    }
    void refreshGit(true)
    void refreshStats()
  })

  // ---- friendly item builders (icon + localized label, raw text in detail) ----
  const shellItem = (shell: ShellList[number], p: Pack): TaskItem => {
    const desc = describeShell(shell.command, `shell ${short(shell.id)}`, p)
    return { kind: "shell", id: shell.id, icon: desc.icon, label: desc.label, detail: shell.command }
  }
  const agentItem = (session: SessionList[number], p: Pack): TaskItem => {
    const desc = describeAgent(session.title, `${p.agent} ${short(session.id)}`)
    const model = modelLineFor(session.id)
    const full = modelFullFor(session.id)
    return {
      kind: "agent",
      id: session.id,
      icon: desc.icon,
      label: desc.label,
      detail: desc.detail,
      ...(model ? { model } : {}),
      ...(full ? { full } : {}),
    }
  }
  const rootItem = (session: SessionList[number], p: Pack, dim: boolean): TaskItem => {
    const cleaned = cleanTitle(session.title ?? "")
    const model = modelLineFor(session.id)
    const full = modelFullFor(session.id)
    return {
      kind: "root",
      id: session.id,
      icon: "💬",
      label: cleaned || p.rootBusy,
      dim: dim || undefined,
      ...(model ? { model } : {}),
      ...(full ? { full } : {}),
    }
  }
  const terminalItem = (pty: PtyInfo, p: Pack): TaskItem => ({
    kind: "terminal",
    id: pty.id,
    icon: "🖥️",
    label: pty.title?.trim() || p.terminal,
  })

  // ---- completed trail: remember labels before they vanish from the reactive lists ----
  const [completed, setCompleted] = createSignal<CompletedItem[]>([])
  const labelCache = new Map<string, TaskItem>()
  const remember = (item: TaskItem, silent = false) => {
    // Old hot-reload instances keep their timers; never let them mutate the
    // trail or ledger of the current plugin generation.
    if (!active()) return
    const at = Date.now()
    setCompleted((list) => [
      ...list.filter((entry) => entry.id !== item.id),
      { ...item, at, ...(silent ? { silent: true } : {}) },
    ])
    // A resumed child can settle again within the retention window; the later
    // trail must not be removed early by this generation's timer.
    setTimeout(() => {
      setCompleted((list) => {
        const next = list.filter((entry) => !(entry.id === item.id && entry.at === at))
        if (!next.some((entry) => entry.id === item.id)) labelCache.delete(item.id)
        return next
      })
    }, RETAIN_MS + 1_000)
  }

  // Reuse cached item objects when their visible fields haven't changed so
  // Solid's <For> (reference-keyed) preserves row components — and their
  // expanded state — across output-progress list events. Function declaration
  // (hoisted) because the tracking effects above run once at creation, before
  // control flow reaches this point.
  function stable(item: TaskItem): TaskItem {
    const cached = labelCache.get(item.id)
    if (
      cached &&
      cached.kind === item.kind &&
      cached.icon === item.icon &&
      cached.label === item.label &&
      cached.dim === item.dim &&
      cached.model === item.model &&
      cached.full === item.full
    )
      return cached
    labelCache.set(item.id, item)
    return item
  }

  // Track disappearing shells (exited or deleted both remove from the store).
  // Reading pack() inside the handler also tracks the language signal, so a
  // language switch refreshes cached labels with no spurious completions
  // (the alive-diff finds nothing missing when only the language changed).
  // Funnel through stable(): replacing the cache entry unconditionally would
  // hand <For> a fresh object on every shell-output tick and rebuild (reset)
  // each running row, killing its expanded state mid-click.
  createEffect(
    on(shells, (list, previous) => {
      for (const shell of list) {
        probe(`shell up ${shell.id}: ${JSON.stringify(shell.command)}`)
        stable(shellItem(shell, pack()))
      }
      if (previous) {
        const alive = new Set(list.map((shell) => shell.id))
        for (const shell of previous) {
          if (!alive.has(shell.id)) remember(shellItem(shell, pack()))
        }
      }
    }),
  )

  // Track subagents transitioning running -> not running.
  createEffect(
    on(agents, (list, previous) => {
      for (const session of list) {
        stable(agentItem(session, pack()))
      }
      if (previous) {
        const alive = new Set(list.map((session) => session.id))
        for (const session of previous) {
          const coveredAt = jobChildHistory.get(session.id)
          if (alive.has(session.id) || (coveredAt !== undefined && Date.now() - coveredAt < JOB_HISTORY_MS)) continue
          remember(agentItem(session, pack()))
        }
      }
    }),
  )

  // Track root sessions transitioning running -> idle. The tab being watched
  // skips the trail entirely: every question/answer would otherwise ring a
  // notification and paint a 30s ghost of a conversation the user just saw
  // answer. Other tabs get the full completion treatment.
  createEffect(
    on(roots, (list, previous) => {
      const current = activeRoot()
      for (const session of list) {
        stable(rootItem(session, pack(), session.id === current))
      }
      if (previous) {
        const alive = new Set(list.map((session) => session.id))
        for (const session of previous) {
          if (alive.has(session.id) || session.id === current) continue
          remember(rootItem(session, pack(), false))
        }
      }
    }),
  )

  // Track terminals closing.
  createEffect(
    on(terminals, (list, previous) => {
      for (const pty of list) {
        stable(terminalItem(pty, pack()))
      }
      if (previous) {
        const alive = new Set(list.map((pty) => pty.id))
        for (const pty of previous) {
          if (!alive.has(pty.id)) remember(terminalItem(pty, pack()))
        }
      }
    }),
  )

  // ---- completion notifications (on by default, persisted toggles) ----
  // Fresh trail entries flow through the coalescer: one popup per short wave,
  // only while blurred, and no duplicate subagent sound (the built-in
  // notifications plugin already plays it).
  const notified = new Set<string>()
  createEffect(
    on(completed, (list, previous) => {
      if (!active() || !notifyEnabled()) return
      const fresh = previous === undefined ? [] : list.filter((entry) => !previous.some((old) => entry.id === old.id))
      for (const entry of fresh) {
        if (entry.silent) continue
        if (entry.kind === "root" && !notifyRootEnabled()) continue
        const key = `${entry.id}:${entry.at}`
        if (notified.has(key)) continue
        notified.add(key)
        if (notified.size > 200) {
          for (const oldest of [...notified].slice(0, 100)) notified.delete(oldest)
        }
        queueNotify(entry)
      }
    }),
  )

  // Background jobs are polled: on 2.2.x the experimental job list reports
  // completed-but-unconsumed subagents (issue #1); on 2.3.0 it also carries live
  // background jobs, so diffing running generations detects normal completions. Stats,
  // provider quota, and working-tree data are independent and cheap enough to
  // poll on their own cadence.
  void syncJobs()
  void refreshStats()
  void refreshQuota()
  void refreshGit()
  void refreshFx()
  const jobTimer = setInterval(() => void syncJobs(), JOB_POLL_MS)
  const statsTimer = setInterval(() => void refreshStats(), STATS_POLL_MS)
  const quotaTimer = setInterval(() => void refreshQuota(), QUOTA_TTL_MS)
  const gitTimer = setInterval(() => void refreshGit(), GIT_POLL_MS)
  const fxTimer = setInterval(() => void refreshFx(), FX_TTL_MS)
  jobTimer.unref?.()
  statsTimer.unref?.()
  quotaTimer.unref?.()
  gitTimer.unref?.()
  fxTimer.unref?.()

  const running = createMemo<TaskItem[]>(() => {
    const p = pack()
    const current = activeRoot()
    return [
      ...roots().map((session) => stable(rootItem(session, p, session.id === current))),
      ...shells().map((shell) => stable(shellItem(shell, p))),
      ...agents().map((session) => stable(agentItem(session, p))),
      ...activeJobs().map((item) => stable(item)),
      ...terminals().map((pty) => stable(terminalItem(pty, p))),
    ]
  })

  // A resumed child can be running again while its previous generation's trail is
  // still fresh; keep only one row per entity id on screen.
  const stale = createMemo(() => {
    const active = new Set(running().map((item) => item.id))
    return completed().filter((entry) => Date.now() - entry.at <= RETAIN_MS && !active.has(entry.id))
  })
  const total = createMemo(() => running().length)
  const grandTotal = createMemo(() => running().length + stale().length)

  createEffect(
    on(
      grandTotal,
      (value) =>
        probe(
          `total=${value} running=${running().length} roots=${roots().length} shells=${shells().length} agents=${agents().length} terminals=${terminals().length} done=${stale().length} session=${activeSession() ?? "-"} lang=${lang()}`,
        ),
      { defer: true },
    ),
  )

  return {
    running,
    stale,
    total,
    grandTotal,
    track,
    lang,
    pack,
    unacked,
    unackedCount,
    ackJob,
    ackAll,
    openJob,
    showCompleted,
    showSettings,
    showQuota,
    refreshAll,
    money,
    moneyBoth,
    status: {
      pref,
      contextInfo,
      sessionUsage,
      todayStats,
      monthStats,
      git,
      quota,
      model: activeModelTag,
    },
  }
}

function Divider(props: { theme: Plugin.Context["theme"] }) {
  // Thin muted rule between modules; truncate keeps it inside narrow sidebars.
  return (
    <text fg={props.theme.text.muted} wrapMode="none" truncate>
      {"─".repeat(20)}
    </text>
  )
}

function TaskRow(props: { item: TaskItem; theme: Plugin.Context["theme"]; pack: Pack; done?: boolean }) {
  const [expanded, setExpanded] = createSignal(false)
  // done and dim share the muted color: dim marks the busy root session of the
  // tab being watched (v1.2), done marks the 30s completion trail.
  const fg = props.done || props.item.dim ? props.theme.text.muted : props.theme.text.base
  const detailText = () => [props.item.detail, props.item.full].filter(Boolean).join(" · ")
  return (
    <box onMouseDown={() => setExpanded((value) => !value)}>
      {/* Host-side truncate clips the title to the actual sidebar width; no
          manual code-point slice, so narrow/wide layouts each get one clean cut. */}
      <text fg={fg} wrapMode="none" truncate>
        {props.done ? "✅" : props.item.icon} {props.item.label}
        {props.done ? props.pack.doneSuffix : ""}
      </text>
      {/* v1.9: model + effort on its own muted line (no indent) so the narrow
          sidebar never clips the model or squeezes the title. */}
      <Show when={props.item.model && !props.done}>
        <text fg={props.theme.text.muted} wrapMode="none" truncate>
          {props.item.model}
        </text>
      </Show>
      <Show when={expanded() && detailText().length > 0}>
        <text fg={props.theme.text.muted}>  {detailText()}</text>
      </Show>
    </box>
  )
}

function StatusCard(props: { context: Plugin.Context; tasks: ReturnType<typeof getStore> }) {
  const p = () => props.tasks.pack()
  const theme = props.context.theme
  const s = props.tasks.status
  // `status` is a nested object; money lives on the store itself. Keep a local
  // alias (and a USD fallback for a store from an older hot-reload generation).
  const money = (usd: number) =>
    typeof props.tasks.money === "function" ? props.tasks.money(usd) : formatMoney(usd, "USD")
  const warning = theme.text.feedback?.warning?.base ?? theme.text.base
  const danger = theme.text.feedback?.error?.base ?? theme.text.base
  // Group headings stay plain base text (white in lucent-orng): the user
  // tried accent hues (action.primary.*, hue.interactive, syntax.type) and
  // preferred neutral headings; the ▌ bar alone marks the group.
  const heading = theme.text.base
  const percentColor = (percent: number | undefined) => {
    if (percent !== undefined && percent >= 95) return danger
    if (percent !== undefined && percent >= 80) return warning
    return theme.text.base
  }
  // One shared severity rule (`quotaLevel`): every window colors on its own,
  // so a quiet 5-hour window no longer decides the color of the weekly one.
  const lineColor = (line: QuotaLine | undefined) => {
    const level = quotaLevel(line)
    return level === 2 ? danger : level === 1 ? warning : theme.text.base
  }
  const contextText = () => {
    const ctx = s.contextInfo()
    if (!ctx) return "—"
    const tokens = `${formatTokens(ctx.tokens)}${ctx.limit ? ` / ${formatTokens(ctx.limit)}` : ""}`
    return `${ctx.percent !== undefined ? `${formatPercent(ctx.percent)} · ` : ""}${tokens}`
  }
  const sessionText = () => {
    const usage = s.sessionUsage()
    if (!usage) return "—"
    const agents = usage.subagents > 0 ? ` · ${usage.subagents}🤖` : ""
    return `${money(usage.cost)} · ${formatTokens(usage.tokens)} tok${agents}`
  }
  const todayText = () => {
    const today = s.todayStats()
    if (!today) return "—"
    return `${money(today.cost)} · ${formatTokens(today.tokens)} tok`
  }
  // M4 does not consume the 5-hour window, so it stays hidden until something
  // actually used it; the weekly window is the number that matters there.
  const minimaxFive = () => usedMinimaxFive(s.quota().minimaxFive)
  const plansShown = () =>
    Boolean(s.quota().zhipuFive || s.quota().zhipuWeek || minimaxFive() || s.quota().minimaxWeek)
  const walletsShown = () => Boolean(s.quota().deepseek || s.quota().minimaxBalance)
  const showQuota = () => plansShown() || walletsShown()
  const modelText = () => s.model?.()
  const modelShown = () => Boolean(s.pref("model") && modelText())
  const quotaShown = () => Boolean(s.pref("quota") && showQuota())
  const gitShown = () => Boolean(s.pref("git") && (s.git()?.branch || (s.git()?.files ?? 0) > 0))
  const topShown = () => Boolean(s.pref("context") || s.pref("session") || s.pref("today") || modelShown())
  return (
    <box>
      <text fg={theme.text.base}>
        <b>{p().status.header}</b>
      </text>
      <Show when={s.pref("context")}>
        <text>
          <span style={{ fg: theme.text.muted }}>{`🧠 ${p().status.context}  `}</span>
          <span style={{ fg: percentColor(s.contextInfo()?.percent) }}>{contextText()}</span>
        </text>
      </Show>
      <Show when={s.pref("session")}>
        <text>
          <span style={{ fg: theme.text.muted }}>{`💬 ${p().status.session}  `}</span>
          <span style={{ fg: theme.text.base }}>{sessionText()}</span>
        </text>
      </Show>
      <Show when={s.pref("today")}>
        <text>
          <span style={{ fg: theme.text.muted }}>{`📅 ${p().status.today}  `}</span>
          <span style={{ fg: theme.text.base }}>{todayText()}</span>
        </text>
      </Show>
      <Show when={modelShown()}>
        <text wrapMode="none" truncate>
          <span style={{ fg: theme.text.muted }}>{`🔮 ${p().status.model}  `}</span>
          <span style={{ fg: theme.text.base }}>{modelText()}</span>
        </text>
      </Show>
      <Show when={topShown() && quotaShown()}>
        <Divider theme={theme} />
      </Show>
      <Show when={quotaShown()}>
        <Show when={plansShown()}>
          <text wrapMode="none">
            <span style={{ fg: heading }}>{`▌ ${p().status.plans}`}</span>
          </text>
          <Show when={s.quota().zhipuFive || s.quota().zhipuWeek}>
            <text wrapMode="none">
              <span style={{ fg: theme.text.base }}>{"  ⚡GLM "}</span>
              <Show when={s.quota().zhipuFive}>
                <span style={{ fg: lineColor(s.quota().zhipuFive) }}>
                  {`5h ${formatPercent(s.quota().zhipuFive?.percent)}`}
                </span>
              </Show>
              <Show when={s.quota().zhipuFive && s.quota().zhipuWeek}>
                <span style={{ fg: theme.text.muted }}>{" · "}</span>
              </Show>
              <Show when={s.quota().zhipuWeek}>
                <span style={{ fg: lineColor(s.quota().zhipuWeek) }}>{`周 ${formatPercent(s.quota().zhipuWeek?.percent)}`}</span>
              </Show>
            </text>
          </Show>
          <Show when={minimaxFive() || s.quota().minimaxWeek}>
            <text wrapMode="none">
              <span style={{ fg: theme.text.base }}>{"  🚀MM "}</span>
              <Show when={minimaxFive()}>
                <span style={{ fg: lineColor(minimaxFive()) }}>
                  {`5h ${formatPercent(minimaxFive()?.percent)}`}
                </span>
              </Show>
              <Show when={minimaxFive() && s.quota().minimaxWeek}>
                <span style={{ fg: theme.text.muted }}>{" · "}</span>
              </Show>
              <Show when={s.quota().minimaxWeek}>
                <span style={{ fg: lineColor(s.quota().minimaxWeek) }}>
                  {`周 ${formatPercent(s.quota().minimaxWeek?.percent)}`}
                </span>
              </Show>
            </text>
          </Show>
        </Show>
        <Show when={walletsShown()}>
          <text wrapMode="none">
            <span style={{ fg: heading }}>{`▌ ${p().status.payg}`}</span>
          </text>
          <Show when={s.quota().deepseek}>
            <text wrapMode="none">
              <span style={{ fg: lineColor(s.quota().deepseek) }}>{`  ${s.quota().deepseek?.short}`}</span>
            </text>
          </Show>
          <Show when={s.quota().minimaxBalance}>
            <text wrapMode="none">
              <span style={{ fg: lineColor(s.quota().minimaxBalance) }}>{`  ${s.quota().minimaxBalance?.short}`}</span>
            </text>
          </Show>
        </Show>
      </Show>
      <Show when={quotaShown() && gitShown()}>
        <Divider theme={theme} />
      </Show>
      <Show when={gitShown()}>
        <text wrapMode="none" truncate>
          <span style={{ fg: theme.text.muted }}>{`⎇ ${p().status.git}  `}</span>
          <span style={{ fg: theme.text.base }}>
            {s.git()?.branch ?? "?"}
            {s.git()?.files ? ` ±${s.git()?.files} +${s.git()?.additions} -${s.git()?.deletions}` : " ✓"}
          </span>
        </text>
      </Show>
      {/* Boundary between the last visible card module and the 后台任务 header
          (always rendered next). When Git is hidden this falls after the quota
          block (or the top metrics), so the two sections still get a rule. */}
      <Show when={topShown() || quotaShown() || gitShown()}>
        <Divider theme={theme} />
      </Show>
    </box>
  )
}

function UnackedRow(props: { item: UnackedJob; tasks: ReturnType<typeof getStore>; theme: Plugin.Context["theme"] }) {
  const warning = props.theme.text.feedback?.warning?.base ?? props.theme.text.base
  return (
    <box onMouseDown={() => props.tasks.openJob(props.item)}>
      <text fg={warning}>
        {jobIcon(props.item.status)} {props.item.label}
      </text>
    </box>
  )
}

export function Taskbar(props: { context: Plugin.Context; sessionID?: string }) {
  probe(`taskbar body sessionID=${props.sessionID}`)
  const warning = props.context.theme.text.feedback?.warning?.base ?? props.context.theme.text.base
  const tasks = getStore(props.context)
  // Reactive on purpose: works whether the host re-creates this component on
  // input change (current behavior) or only updates props (Solid convention).
  createEffect(() => tasks.track(props.sessionID))
  const idle = () => tasks.grandTotal() === 0 && tasks.unackedCount() === 0
  return (
    <box>
      <StatusCard context={props.context} tasks={tasks} />
      <text fg={tasks.grandTotal() > 0 ? props.context.theme.text.base : props.context.theme.text.muted}>
        <b>{tasks.pack().header}</b>
        <Show when={idle()}>
          <span style={{ fg: props.context.theme.text.muted }}>{` ${tasks.pack().idle}`}</span>
        </Show>
      </text>
      <Show when={tasks.unackedCount() > 0}>
        <text fg={warning}>
          <b>{tasks.pack().status.unacked(tasks.unackedCount())}</b>
        </text>
        <For each={tasks.unacked()}>
          {(item) => <UnackedRow item={item} tasks={tasks} theme={props.context.theme} />}
        </For>
      </Show>
      <For each={tasks.running()}>{(item) => <TaskRow item={item} theme={props.context.theme} pack={tasks.pack()} />}</For>
      <For each={tasks.stale()}>{(item) => <TaskRow item={item} theme={props.context.theme} pack={tasks.pack()} done />}</For>
    </box>
  )
}

/** One-line fallback for when the sidebar is collapsed; silent when idle. */
export function FooterBadge(props: { context: Plugin.Context; sessionID?: string }) {
  probe("footer body")
  const tasks = getStore(props.context)
  // The footer input carries the composer's sessionID — tracking it gives
  // footer-only mode (no sidebar) the right language and terminal list.
  createEffect(() => tasks.track(props.sessionID))
  const label = () => {
    const p = tasks.pack()
    const parts: string[] = []
    // Dim rows (the current tab's own busy session) are foreground work the
    // user is watching — the footer badge counts background work only.
    const runningCount = tasks.running().filter((item) => !item.dim).length
    const doneCount = tasks.stale().length
    if (tasks.unackedCount() > 0) parts.push(`🎫${tasks.unackedCount()}`)
    if (runningCount > 0) parts.push(p.footer.tasks(runningCount, doneCount))
    else if (doneCount > 0) parts.push(p.footer.doneOnly(doneCount))
    // The footer is the collapsed-sidebar fallback; keep it to the one number
    // that matters at a glance. The built-in prompt footer already shows
    // context %, so only a low quota warning is added here.
    if (tasks.status.pref("footer")) {
      // One short token whatever the number of warnings: the badge shares its
      // row with the built-in footer, and listing every window made it wrap.
      const low = lowProviderCount(tasks.status.quota())
      if (low > 0) parts.push(p.footer.quotaWarn(low))
    }
    return parts.length > 0 ? parts.join(" · ") : undefined
  }
  return (
    <Show when={label() !== undefined}>
      {/* wrapMode="none" like every built-in footer text: the row never grows a second line. */}
      <text fg={props.context.theme.text.base} wrapMode="none">
        {label()}
      </text>
    </Show>
  )
}

export default Plugin.define({
  id: "oc-taskbar",
  setup(context) {
    probe("setup")
    // Warm up tracking immediately: the store starts accumulating the
    // completed trail from plugin load, before any badge mounts.
    getStore(context)
    context.keymap.layer(() => ({
      // The slash autocomplete pushes its own keymap mode while open, and
      // non-global layers become unreachable in that mode (2.3.0), which hides
      // plugin slash commands exactly when the menu needs them.
      mode: "global",
      commands: [
        {
          id: "oc-taskbar.statusline",
          title: "Statusline settings",
          description: "Toggle the usage metrics shown in the sidebar and footer",
          group: "oc-taskbar",
          slash: { name: "statusline" },
          run: () => {
            void getStore(context).showSettings()
          },
        },
        {
          id: "oc-taskbar.quota",
          title: "Usage and quota details",
          description: "Show session context, daily/monthly usage, and provider quota",
          group: "oc-taskbar",
          slash: { name: "quota" },
          run: () => {
            void getStore(context).showQuota()
          },
        },
        {
          id: "oc-taskbar.completed",
          title: "Unacknowledged background jobs",
          description: "Review completed background subagents; append 'all' to mark every item read",
          group: "oc-taskbar",
          slash: { name: "completed", arguments: true },
          run: (input) => {
            const tasks = getStore(context)
            if (input?.trim().toLowerCase() === "all") tasks.ackAll()
            else void tasks.showCompleted()
          },
        },
      ],
    }))
    // Slash commands are host keymap entries; probe them once so a version
    // change that drops plugin commands is visible in the startup log.
    setTimeout(() => {
      const keymap = context.keymap as any
      const pop = keymap.mode?.push?.("autocomplete")
      try {
        const list = keymap.commands?.() as Array<any>
        const ours = (list ?? []).filter((command) => String(command.id).startsWith("oc-taskbar."))
        probe(`commands ${ours.map((command) => command.slash?.name ?? command.id).join(",") || "none"}`)
      } catch (error) {
        probe(`commands fail ${String(error)}`)
      } finally {
        pop?.()
      }
    }, 2_000)
    context.ui.slot({
      append: "sidebar.content",
      render: (props) => <Taskbar context={context} sessionID={props.sessionID} />,
    })
    context.ui.slot({
      prepend: "prompt.footer",
      render: (props) => <FooterBadge context={context} sessionID={props.sessionID} />,
    })
  },
})
