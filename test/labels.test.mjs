// Characterization tests for labels.ts: pins the current behavior of language
// detection, the zh/en packs, shell classification and task labels.
// Run with `npm test`. No dependencies: Node >= 22.18 imports the .ts module through type stripping.
import { describe, it } from "node:test"
import assert from "node:assert/strict"
import * as l from "../labels.ts"

const fakePack = () => ({
  shell: {
    label: {
      test: "L-test",
      build: "L-build",
      install: "L-install",
      commit: "L-commit",
      sync: "L-sync",
      search: "L-search",
      inspect: "L-inspect",
      copy: "L-copy",
      move: "L-move",
      http: "L-http",
    },
    other: "OTHER",
    run: (c) => `RUN <${c}>`,
    copyOne: (n) => `COPY <${n}>`,
    moveOne: (n) => `MOVE <${n}>`,
  },
})

describe("ENV_LANG", () => {
  it("is undefined, zh or en", () => {
    assert.strictEqual(l.ENV_LANG === undefined || l.ENV_LANG === "zh" || l.ENV_LANG === "en", true, `ENV_LANG: ${JSON.stringify(l.ENV_LANG)}`)
  })
})

describe("detectLang", () => {
  const cases = [
    ["", "en"],
    ["Fix login bug", "en"],
    ["12345 !!!", "en"],
    ["修复登录问题", "zh"],
    ["东京", "zh"],
    ["ログインを修正する", "en"],
    ["로그인 수정", "en"],
    ["Fix 登录 bug", "zh"],
    ["auth logins 修", "zh"],
    ["auth loginsx 修", "en"],
  ]
  for (const [text, expected] of cases) {
    it(`${JSON.stringify(text)} -> ${expected}`, () => {
      assert.strictEqual(l.detectLang(text), expected, `input: ${JSON.stringify(text)}`)
    })
  }
})

describe("positional", () => {
  const cases = [
    [[], []],
    [["-n", "foo"], ["foo"]],
    [["--flag", "a", "b", "/XD"], ["a", "b"]],
    [["a", "b"], ["a", "b"]],
    [["-only"], []],
    [["-n", "foo", "-i", "x"], ["foo"]],
    [["/MIR", "src", "dst"], ["src", "dst"]],
    [["/XD", "a"], ["a"]],
  ]
  for (const [args, expected] of cases) {
    it(`${JSON.stringify(args)} -> ${JSON.stringify(expected)}`, () => {
      assert.deepStrictEqual(l.positional(args), expected, `input: ${JSON.stringify(args)}`)
    })
  }
})

describe("unwrapCommand", () => {
  const cases = [
    [`powershell -Command "npm test"`, "npm test"],
    ["cmd /c npm test", "npm test"],
    ["sh -c 'npm test'", "npm test"],
    [`pwsh -NoProfile -Command "git status"`, "git status"],
    ["npm test", "npm test"],
    [`powershell -Command "cmd /c npm test"`, "npm test"],
    [`   cmd /c   "git status"   `, "git status"],
    [`powershell -Command "cmd /c sh -c 'bash -c npm test'"`, "bash -c npm test"],
  ]
  for (const [raw, expected] of cases) {
    it(`${JSON.stringify(raw)} -> ${JSON.stringify(expected)}`, () => {
      assert.strictEqual(l.unwrapCommand(raw), expected, `input: ${JSON.stringify(raw)}`)
    })
  }
})

describe("classifyShell", () => {
  const cases = [
    // git
    [["git", ["commit", "-m", "x"]], "commit"],
    [["git", ["-C", "repo", "commit"]], "commit"],
    [["git", ["status"]], "inspect"],
    [["git", ["log", "-3"]], "inspect"],
    [["git", ["show"]], "inspect"],
    [["git", ["diff"]], "inspect"],
    [["git", ["blame", "f"]], "inspect"],
    [["git", ["push"]], "sync"],
    [["git", ["pull"]], "sync"],
    [["git", ["fetch"]], "sync"],
    [["git", ["clone", "x"]], undefined],
    [["git", ["stash"]], undefined],
    // npm-like
    [["npm", ["test"]], "test"],
    [["npm", ["run", "test:unit"]], "test"],
    [["npm", ["run", "build"]], "build"],
    [["yarn", ["build"]], "build"],
    [["npm", ["install"]], "install"],
    [["pnpm", ["i"]], "install"],
    [["yarn", ["add", "x"]], "install"],
    [["npm", ["run", "lint"]], undefined],
    [["npx", ["exec", "vitest", "run"]], undefined],
    // other tools
    [["cargo", ["add", "serde"]], "install"],
    [["cargo", ["test"]], "test"],
    [["go", ["build", "./..."]], "build"],
    [["go", ["vet"]], undefined],
    [["pytest", []], "test"],
    [["vitest", ["run"]], "test"],
    [["tsc", ["--noEmit"]], "build"],
    [["vite", ["build"]], "build"],
    [["make", []], "build"],
    [["pip", ["install", "x"]], "install"],
    [["pip", ["list"]], undefined],
    [["rg", ["-n", "foo"]], "search"],
    [["Get-ChildItem", ["src"]], "search"],
    [["cat", ["a.txt"]], "inspect"],
    [["type", ["x"]], "inspect"],
    [["robocopy", ["src", "dst", "/MIR"]], "copy"],
    [["Copy-Item", ["a", "b"]], "copy"],
    [["scp", ["a", "h:b"]], "copy"],
    [["mv", ["a", "b"]], "move"],
    [["Move-Item", ["a", "b"]], "move"],
    [["curl", ["-s", "u"]], "http"],
    [["iwr", ["u"]], "http"],
    [["wget", ["u"]], "http"],
    // unknown and case sensitivity
    [["unknown", ["x"]], undefined],
    [["", ["x"]], undefined],
    [["NPM", ["test"]], undefined],
    [["Git", ["status"]], undefined],
  ]
  for (const [[exe, args], expected] of cases) {
    it(`${JSON.stringify(exe)} ${JSON.stringify(args)} -> ${String(expected)}`, () => {
      assert.strictEqual(l.classifyShell(exe, args), expected, `input: ${JSON.stringify([exe, args])}`)
    })
  }
})

describe("garnishPath", () => {
  const cases = [
    [["src", "C:\\dst\\plugin", "/MIR"], "plugin"],
    [["a", "b"], "b"],
    [["src", "dst/"], "dst"],
    [["a/b/c.txt"], "c.txt"],
    [["-only"], undefined],
    [["a", "x".repeat(30)], undefined],
  ]
  for (const [args, expected] of cases) {
    it(`${JSON.stringify(args)} -> ${JSON.stringify(expected)}`, () => {
      assert.strictEqual(l.garnishPath(args), expected, `input: ${JSON.stringify(args)}`)
    })
  }
})

describe("cleanTitle", () => {
  const cases = [
    [`  "修复登录"  `, "修复登录"],
    ["【审查】", "审查"],
    ["『调研』", "调研"],
    ['""', ""],
    ['"  "', ""],
    ["「调研」", "调研"],
    ["（审查）", "审查"],
    ["-x-", "x"],
    ["'调研'", "调研"],
    ["(审查)", "审查"],
  ]
  for (const [title, expected] of cases) {
    it(`${JSON.stringify(title)} -> ${JSON.stringify(expected)}`, () => {
      assert.strictEqual(l.cleanTitle(title), expected, `input: ${JSON.stringify(title)}`)
    })
  }
})

describe("describeAgent", () => {
  it("empty title falls back to the name without detail", () => {
    assert.deepStrictEqual(l.describeAgent("", "agent abc"), { icon: "🤖", label: "agent abc" }, `input: ""`)
  })
  it("undefined title falls back to the name without detail", () => {
    assert.deepStrictEqual(l.describeAgent(undefined, "agent abc"), { icon: "🤖", label: "agent abc" }, `input: undefined`)
  })
  it("whitespace-only title falls back to the name without detail", () => {
    assert.deepStrictEqual(l.describeAgent("  ", "agent abc"), { icon: "🤖", label: "agent abc" }, `input: "  "`)
  })
  it("explore rule", () => {
    assert.deepStrictEqual(l.describeAgent("探索登录流程", "x"), { icon: "🔍", label: "探索登录流程", detail: "探索登录流程" }, `input: "探索登录流程"`)
  })
  it("fix rule", () => {
    const r = l.describeAgent("Fix login bug", "x")
    assert.strictEqual(r.icon, "🔧", `input: "Fix login bug"`)
  })
  it("investigate rule", () => {
    const r = l.describeAgent("Investigate quota API", "x")
    assert.strictEqual(r.icon, "🔍", `input: "Investigate quota API"`)
  })
  it("implement rule", () => {
    const r = l.describeAgent("Implement labels module", "x")
    assert.strictEqual(r.icon, "✍️", `input: "Implement labels module"`)
  })
  it("review rule", () => {
    const r = l.describeAgent("Review the diff", "x")
    assert.strictEqual(r.icon, "🧐", `input: "Review the diff"`)
  })
  it("test rule", () => {
    const r = l.describeAgent("测试登录", "x")
    assert.strictEqual(r.icon, "🧪", `input: "测试登录"`)
  })
  it("docs rule", () => {
    const r = l.describeAgent("Update README", "x")
    assert.strictEqual(r.icon, "📝", `input: "Update README"`)
  })
  it("no rule match", () => {
    const r = l.describeAgent("整理杂项", "x")
    assert.strictEqual(r.icon, "🤖", `input: "整理杂项"`)
  })
  it("build rule precedes test rule", () => {
    const r = l.describeAgent("Test the build", "x")
    assert.strictEqual(r.icon, "✍️", `input: "Test the build"`)
  })
  it("debug rule precedes test rule", () => {
    const r = l.describeAgent("Debug the tests", "x")
    assert.strictEqual(r.icon, "🔧", `input: "Debug the tests"`)
  })
  it("write rule precedes test rule", () => {
    const r = l.describeAgent("Write the tests", "x")
    assert.strictEqual(r.icon, "✍️", `input: "Write the tests"`)
  })
  it("rule matching is case-insensitive", () => {
    const r = l.describeAgent("REVIEW", "x")
    assert.strictEqual(r.icon, "🧐", `input: "REVIEW"`)
  })
  it("strips outer quotes from the label but keeps the raw title in detail", () => {
    assert.deepStrictEqual(l.describeAgent('"审查登录"', "x"), { icon: "🧐", label: "审查登录", detail: '"审查登录"' }, `input: "\\"审查登录\\""`)
  })
})

describe("describeShell", () => {
  it("undefined command falls back to the shell name", () => {
    assert.deepStrictEqual(l.describeShell(undefined, "shell 1", fakePack()), { icon: "💻", label: "RUN <shell 1>" }, `input: undefined`)
  })
  it("whitespace command falls back to the shell name", () => {
    assert.deepStrictEqual(l.describeShell("   ", "shell 1", fakePack()), { icon: "💻", label: "RUN <shell 1>" }, `input: "   "`)
  })
  it("npm test is a test", () => {
    assert.deepStrictEqual(l.describeShell("npm test", "shell 1", fakePack()), { icon: "🧪", label: "L-test" }, `input: "npm test"`)
  })
  it("cd prefix is skipped for classification", () => {
    const r = l.describeShell("cd app && npm test", "shell 1", fakePack())
    assert.strictEqual(r.label, "L-test", `input: "cd app && npm test"`)
  })
  it("semicolon separates segments like && does", () => {
    assert.deepStrictEqual(l.describeShell("echo hi; npm test", "shell 1", fakePack()), { icon: "🧪", label: "L-test" }, `input: "echo hi; npm test"`)
  })
  it("bare cd never becomes the label", () => {
    assert.deepStrictEqual(l.describeShell("cd app", "shell 1", fakePack()), { icon: "💻", label: "RUN <cd>" }, `input: "cd app"`)
  })
  it("the fallback keeps the first segment's exe, not the last", () => {
    assert.deepStrictEqual(l.describeShell("cd app && echo hi", "shell 1", fakePack()), { icon: "💻", label: "RUN <cd>" }, `input: "cd app && echo hi"`)
  })
  it("build after echo classifies", () => {
    const r = l.describeShell("echo hi && npm run build", "shell 1", fakePack())
    assert.strictEqual(r.label, "L-build", `input: "echo hi && npm run build"`)
  })
  it("first classifiable segment wins", () => {
    const r = l.describeShell("npm test || npm run build", "shell 1", fakePack())
    assert.strictEqual(r.label, "L-test", `input: "npm test || npm run build"`)
  })
  it("splits newline segments", () => {
    const r = l.describeShell("cd a\ncd b\nnpm test", "shell 1", fakePack())
    assert.strictEqual(r.label, "L-test", `input: "cd a\\ncd b\\nnpm test"`)
  })
  it("unwraps powershell wrapper", () => {
    const r = l.describeShell(`powershell -Command "npm test"`, "shell 1", fakePack())
    assert.strictEqual(r.label, "L-test", `input: powershell -Command "npm test"`)
  })
  it("git commit", () => {
    const r = l.describeShell("git commit -m x", "shell 1", fakePack())
    assert.strictEqual(r.label, "L-commit", `input: "git commit -m x"`)
  })
  it("git push", () => {
    const r = l.describeShell("git push", "shell 1", fakePack())
    assert.strictEqual(r.label, "L-sync", `input: "git push"`)
  })
  it("git status", () => {
    const r = l.describeShell("git status", "shell 1", fakePack())
    assert.strictEqual(r.label, "L-inspect", `input: "git status"`)
  })
  it("git clone falls back to the exe", () => {
    assert.deepStrictEqual(l.describeShell("git clone x", "shell 1", fakePack()), { icon: "💻", label: "RUN <git>" }, `input: "git clone x"`)
  })
  it("robocopy garnish picks the destination basename", () => {
    assert.deepStrictEqual(l.describeShell("robocopy src C:\\dst\\plugin /MIR", "shell 1", fakePack()), { icon: "📂", label: "COPY <plugin>" }, `input: "robocopy src C:\\\\dst\\\\plugin /MIR"`)
  })
  it("robocopy trailing switch does not leak into the name", () => {
    const r = l.describeShell("robocopy src dst /XD .git", "shell 1", fakePack())
    assert.strictEqual(r.label, "COPY <dst>", `input: "robocopy src dst /XD .git"`)
  })
  it("mv garnishes the destination", () => {
    const r = l.describeShell("mv a b", "shell 1", fakePack())
    assert.strictEqual(r.label, "MOVE <b>", `input: "mv a b"`)
  })
  it("scp garnishes the destination", () => {
    const r = l.describeShell("scp a b", "shell 1", fakePack())
    assert.strictEqual(r.label, "COPY <b>", `input: "scp a b"`)
  })
  it("long destination falls back to the generic copy label", () => {
    assert.deepStrictEqual(l.describeShell("cp a " + "x".repeat(30), "shell 1", fakePack()), { icon: "📂", label: "L-copy" }, `input: "cp a " + 30 x's`)
  })
  it("powershell variable assignment is not a command", () => {
    assert.deepStrictEqual(l.describeShell("$probeLog = 1", "shell 1", fakePack()), { icon: "💻", label: "OTHER" }, `input: "$probeLog = 1"`)
  })
  it("powershell static call is not a command", () => {
    const r = l.describeShell("[Console]::WriteLine(1)", "shell 1", fakePack())
    assert.strictEqual(r.label, "OTHER", `input: "[Console]::WriteLine(1)"`)
  })
  it("full path and .exe are stripped", () => {
    const r = l.describeShell("C:\\tools\\git.exe status", "shell 1", fakePack())
    assert.strictEqual(r.label, "L-inspect", `input: "C:\\\\tools\\\\git.exe status"`)
  })
  it("full path and .cmd are stripped", () => {
    const r = l.describeShell("C:\\tools\\npm.cmd test", "shell 1", fakePack())
    assert.strictEqual(r.label, "L-test", `input: "C:\\\\tools\\\\npm.cmd test"`)
  })
})

describe("PACKS and SHELL_ICON", () => {
  const packKeys = [
    "agent", "doneSuffix", "footer", "header", "idle", "notifyAgents",
    "notifyDone", "notifyJoin", "notifyRoots", "notifyShells", "rootBusy",
    "shell", "status", "terminal",
  ]
  const shellKeys = ["build", "commit", "copy", "http", "inspect", "install", "move", "search", "sync", "test"]

  it("zh pack has the expected top-level keys", () => {
    assert.deepStrictEqual(Object.keys(l.PACKS.zh).sort(), packKeys)
  })
  it("en pack has the expected top-level keys", () => {
    assert.deepStrictEqual(Object.keys(l.PACKS.en).sort(), packKeys)
  })
  it("zh and en shell subobject keys match", () => {
    assert.deepStrictEqual(Object.keys(l.PACKS.zh.shell).sort(), Object.keys(l.PACKS.en.shell).sort())
  })
  it("zh and en footer subobject keys match", () => {
    assert.deepStrictEqual(Object.keys(l.PACKS.zh.footer).sort(), Object.keys(l.PACKS.en.footer).sort())
  })
  it("zh and en status subobject keys match", () => {
    assert.deepStrictEqual(Object.keys(l.PACKS.zh.status).sort(), Object.keys(l.PACKS.en.status).sort())
  })
  it("zh shell.label has the expected keys", () => {
    assert.deepStrictEqual(Object.keys(l.PACKS.zh.shell.label).sort(), shellKeys)
  })
  it("SHELL_ICON has the expected keys", () => {
    assert.deepStrictEqual(Object.keys(l.SHELL_ICON).sort(), shellKeys)
  })

  const topStrings = ["header", "idle", "doneSuffix", "terminal", "agent", "rootBusy", "notifyJoin"]
  for (const lang of ["zh", "en"]) {
    for (const key of topStrings) {
      it(`${lang}.${key} is a non-empty string`, () => {
        const v = l.PACKS[lang][key]
        assert.strictEqual(typeof v === "string" && v.length > 0, true, `input: ${lang}.${key}`)
      })
    }
    it(`${lang}.shell.other is a non-empty string`, () => {
      const v = l.PACKS[lang].shell.other
      assert.strictEqual(typeof v === "string" && v.length > 0, true, `input: ${lang}.shell.other`)
    })
    const statusStrings = [
      "header", "context", "session", "today", "quota", "model", "plans", "payg", "paygShort",
      "plansTitle", "paygTitle", "git", "unackedTitle", "ack", "ackAll", "open", "none",
      "settingsTitle", "refresh", "quotaTitle", "noQuota", "mPlanNote", "inPlan",
    ]
    for (const key of statusStrings) {
      it(`${lang}.status.${key} is a non-empty string`, () => {
        const v = l.PACKS[lang].status[key]
        assert.strictEqual(typeof v === "string" && v.length > 0, true, `input: ${lang}.status.${key}`)
      })
    }
  }

  const fnFields = [
    ["notifyDone", (p) => p.notifyDone],
    ["notifyAgents", (p) => p.notifyAgents],
    ["notifyRoots", (p) => p.notifyRoots],
    ["notifyShells", (p) => p.notifyShells],
    ["shell.run", (p) => p.shell.run],
    ["shell.copyOne", (p) => p.shell.copyOne],
    ["shell.moveOne", (p) => p.shell.moveOne],
    ["footer.tasks", (p) => p.footer.tasks],
    ["footer.doneOnly", (p) => p.footer.doneOnly],
    ["footer.quotaWarn", (p) => p.footer.quotaWarn],
    ["status.unacked", (p) => p.status.unacked],
    ["status.inPlanMonth", (p) => p.status.inPlanMonth],
  ]
  for (const lang of ["zh", "en"]) {
    for (const [name, get] of fnFields) {
      it(`${lang}.${name} is a function`, () => {
        assert.strictEqual(typeof get(l.PACKS[lang]), "function", `input: ${lang}.${name}`)
      })
    }
  }

  describe("zh literals", () => {
    it("header", () => assert.strictEqual(l.PACKS.zh.header, "📋 后台任务"))
    it("idle", () => assert.strictEqual(l.PACKS.zh.idle, "😴 暂无任务"))
    it("rootBusy", () => assert.strictEqual(l.PACKS.zh.rootBusy, "主会话进行中"))
    it("terminal", () => assert.strictEqual(l.PACKS.zh.terminal, "终端"))
    it("agent", () => assert.strictEqual(l.PACKS.zh.agent, "子代理"))
    it("shell.other", () => assert.strictEqual(l.PACKS.zh.shell.other, "后台命令"))
    it("shell.label", () => {
      assert.deepStrictEqual(l.PACKS.zh.shell.label, {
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
      })
    })
    it("status.header", () => assert.strictEqual(l.PACKS.zh.status.header, "📊 用量"))
    it("status.model", () => assert.strictEqual(l.PACKS.zh.status.model, "模型"))
    it("status.plans", () => assert.strictEqual(l.PACKS.zh.status.plans, "订阅"))
    it("status.payg", () => assert.strictEqual(l.PACKS.zh.status.payg, "算力"))
    it("footer.tasks(2, 1)", () => assert.strictEqual(l.PACKS.zh.footer.tasks(2, 1), "🏃2 +1✅"))
    it("footer.doneOnly(1)", () => assert.strictEqual(l.PACKS.zh.footer.doneOnly(1), "✅1"))
    it("footer.quotaWarn(2)", () => assert.strictEqual(l.PACKS.zh.footer.quotaWarn(2), "⚠ 配额 2"))
    it("shell.run", () => assert.strictEqual(l.PACKS.zh.shell.run("npm"), "运行 npm"))
    it("shell.copyOne", () => assert.strictEqual(l.PACKS.zh.shell.copyOne("dst"), "复制 · dst"))
    it("shell.moveOne", () => assert.strictEqual(l.PACKS.zh.shell.moveOne("dst"), "移动 · dst"))
    it("doneSuffix", () => assert.strictEqual(l.PACKS.zh.doneSuffix, " · 完成了"))
    it("notifyJoin", () => assert.strictEqual(l.PACKS.zh.notifyJoin, "；"))
    it("notifyDone", () => assert.strictEqual(l.PACKS.zh.notifyDone("npm test"), "✅ npm test 完成了"))
    it("notifyAgents(3)", () => assert.strictEqual(l.PACKS.zh.notifyAgents(3), "✅ 3 个子代理完成了"))
    it("notifyRoots(2)", () => assert.strictEqual(l.PACKS.zh.notifyRoots(2), "✅ 2 个主会话完成了"))
    it("notifyShells(1)", () => assert.strictEqual(l.PACKS.zh.notifyShells(1), "✅ 1 个后台命令完成了"))
    it("footer.tasks(2, 0) omits the done part", () => assert.strictEqual(l.PACKS.zh.footer.tasks(2, 0), "🏃2"))
    it("status.unacked(2)", () => assert.strictEqual(l.PACKS.zh.status.unacked(2), "🎫 未确认 (2)"))
    it("status.noQuota", () => assert.strictEqual(l.PACKS.zh.status.noQuota, "未找到可用的 DeepSeek / GLM / MiniMax 凭证"))
    it("status.mPlanNote", () => assert.strictEqual(l.PACKS.zh.status.mPlanNote, "M Plan 为订阅制：金额按量价折算，订阅内不另行扣费"))
    it("status.inPlan", () => assert.strictEqual(l.PACKS.zh.status.inPlan, "订阅内"))
    it("status.inPlanMonth($1)", () => assert.strictEqual(l.PACKS.zh.status.inPlanMonth("$1"), "（含 M Plan 订阅内 $1）"))
  })

  describe("en literals", () => {
    it("header", () => assert.strictEqual(l.PACKS.en.header, "📋 Background"))
    it("idle", () => assert.strictEqual(l.PACKS.en.idle, "😴 all clear"))
    it("rootBusy", () => assert.strictEqual(l.PACKS.en.rootBusy, "main session busy"))
    it("terminal", () => assert.strictEqual(l.PACKS.en.terminal, "terminal"))
    it("agent", () => assert.strictEqual(l.PACKS.en.agent, "subagent"))
    it("shell.other", () => assert.strictEqual(l.PACKS.en.shell.other, "background command"))
    it("shell.label", () => {
      assert.deepStrictEqual(l.PACKS.en.shell.label, {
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
      })
    })
    it("status.header", () => assert.strictEqual(l.PACKS.en.status.header, "📊 Usage"))
    it("status.model", () => assert.strictEqual(l.PACKS.en.status.model, "Model"))
    it("status.plans", () => assert.strictEqual(l.PACKS.en.status.plans, "Plans"))
    it("status.payg", () => assert.strictEqual(l.PACKS.en.status.payg, "Pay-as-you-go"))
    it("footer.tasks(2, 1)", () => assert.strictEqual(l.PACKS.en.footer.tasks(2, 1), "🏃2 +1✅"))
    it("footer.doneOnly(1)", () => assert.strictEqual(l.PACKS.en.footer.doneOnly(1), "✅1"))
    it("footer.quotaWarn(2)", () => assert.strictEqual(l.PACKS.en.footer.quotaWarn(2), "⚠ quota 2"))
    it("shell.run", () => assert.strictEqual(l.PACKS.en.shell.run("npm"), "Run npm"))
    it("shell.copyOne", () => assert.strictEqual(l.PACKS.en.shell.copyOne("dst"), "Copy · dst"))
    it("shell.moveOne", () => assert.strictEqual(l.PACKS.en.shell.moveOne("dst"), "Move · dst"))
    it("doneSuffix", () => assert.strictEqual(l.PACKS.en.doneSuffix, " · done"))
    it("notifyJoin", () => assert.strictEqual(l.PACKS.en.notifyJoin, "; "))
    it("notifyDone", () => assert.strictEqual(l.PACKS.en.notifyDone("npm test"), "✅ npm test finished"))
    it("notifyAgents(3)", () => assert.strictEqual(l.PACKS.en.notifyAgents(3), "✅ 3 subagents finished"))
    it("notifyRoots(2)", () => assert.strictEqual(l.PACKS.en.notifyRoots(2), "✅ 2 sessions finished"))
    it("notifyShells(1)", () => assert.strictEqual(l.PACKS.en.notifyShells(1), "✅ 1 background commands finished"))
    it("footer.tasks(2, 0) omits the done part", () => assert.strictEqual(l.PACKS.en.footer.tasks(2, 0), "🏃2"))
    it("status.unacked(2)", () => assert.strictEqual(l.PACKS.en.status.unacked(2), "🎫 unacked (2)"))
    it("status.noQuota", () => assert.strictEqual(l.PACKS.en.status.noQuota, "No usable DeepSeek / GLM / MiniMax credential found"))
    it("status.mPlanNote", () => assert.strictEqual(l.PACKS.en.status.mPlanNote, "M Plan is a subscription: amounts are pay-as-you-go equivalents, not extra charges"))
    it("status.inPlan", () => assert.strictEqual(l.PACKS.en.status.inPlan, "in plan"))
    it("status.inPlanMonth($1)", () => assert.strictEqual(l.PACKS.en.status.inPlanMonth("$1"), " (incl. $1 M Plan)"))
  })

  it("describeShell with the real zh pack", () => {
    assert.deepStrictEqual(l.describeShell("npm test", "shell 1", l.PACKS.zh), { icon: "🧪", label: "运行测试" })
  })
  it("describeShell with the real en pack", () => {
    assert.deepStrictEqual(l.describeShell("npm test", "shell 1", l.PACKS.en), { icon: "🧪", label: "Run tests" })
  })
})
