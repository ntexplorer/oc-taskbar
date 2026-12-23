// Task labels and language packs for oc-taskbar: language detection, the zh/en
// packs, shell-command classification, and the emoji + human-language labels
// shown for shells and sub-agents. Pure functions and data only — nothing here
// touches the host, the store, or the network, so `npm test` can import this
// file directly. Moved verbatim from tui.tsx on 2026-12-23; the only change is
// the `export` keyword, on the declarations tui.tsx uses and on a few helpers
// that are exported so the tests can reach them. tui.tsx owns the language
// choice (see `lang` / `pack`).
// ---------------------------------------------------------------------------
// Localization. The display language follows the root session's title — the
// host generates it from the user's first message, so it tracks the language
// the user writes in. OC_TASKBAR_LANG=zh|en forces a pack and skips
// detection. Adding a language = adding one entry to PACKS.
// ---------------------------------------------------------------------------

export type Lang = "zh" | "en"

export const ENV_LANG: Lang | undefined =
  process.env.OC_TASKBAR_LANG === "zh" || process.env.OC_TASKBAR_LANG === "en" ? process.env.OC_TASKBAR_LANG : undefined

const HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g
const KANA_HANGUL = /[\u3040-\u30ff\uac00-\ud7af]/g

export function detectLang(text: string): Lang {
  const han = text.match(HAN)?.length ?? 0
  if (han === 0) return "en"
  // Kana/Hangul means Japanese/Korean — no packs for those yet, so fall back
  // to English rather than showing Chinese strings.
  if ((text.match(KANA_HANGUL)?.length ?? 0) > 0) return "en"
  const letters = text.match(/[A-Za-z]/g)?.length ?? 0
  return letters === 0 || han * 10 >= letters ? "zh" : "en"
}

type ShellKey = "test" | "build" | "install" | "commit" | "sync" | "search" | "inspect" | "copy" | "move" | "http"

export type Pack = {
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

export const PACKS: Record<Lang, Pack> = {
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

export const SHELL_ICON: Record<ShellKey, string> = {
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
export function unwrapCommand(raw: string): string {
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
export function positional(args: string[]): string[] {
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

export function classifyShell(exe: string, args: string[]): ShellKey | undefined {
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
export function garnishPath(args: string[]): string | undefined {
  const pos = positional(args)
  const last = pos[pos.length - 1]
  if (!last) return undefined
  const name = last.split(/[\\/]/).filter(Boolean).pop()
  if (!name || name.length > 24) return undefined
  return name
}

export function describeShell(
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

export function cleanTitle(title: string): string {
  return title
    .trim()
    .replace(/^[\s"'「『【（(-]+/, "")
    .replace(/[\s"'」』】）)-]+$/, "")
    .trim()
}

export function describeAgent(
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
