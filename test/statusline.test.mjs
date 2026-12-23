// Unit tests for statusline.ts: pure formatters/parsers plus quota parsing with an injected fetch.
// Run with `npm test`. No dependencies: Node >= 22.18 imports the .ts module through type stripping.
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import * as s from "../statusline.ts"

// `fetchQuota` reads the manual hide switch from the environment by default;
// tests must not inherit whatever the developer has exported.
delete process.env.OC_TASKBAR_HIDE

// Registers one test asserting deep equality.
const eq = (name, actual, expected) => it(name, () => assert.deepStrictEqual(actual, expected))

describe("tokens and money", () => {
  eq("tokensTotal sums every field", s.tokensTotal({ input: 1, output: 2, reasoning: 3, cache: { read: 4, write: 5 } }), 15)
  eq("tokensTotal of nothing is 0", s.tokensTotal(undefined), 0)
  eq("formatTokens below 1k", s.formatTokens(999), "999")
  eq("formatTokens 1.2k", s.formatTokens(1234), "1.2k")
  eq("formatTokens 12k", s.formatTokens(12345), "12k")
  eq("formatTokens 1.50M", s.formatTokens(1_500_000), "1.50M")
  eq("formatTokens 12.3M", s.formatTokens(12_300_000), "12.3M")
  eq("formatCost zero", s.formatCost(0), "$0")
  eq("formatCost tiny", s.formatCost(0.0042), "$0.0042")
  eq("formatCost below 1", s.formatCost(0.5), "$0.500")
  eq("formatCost below 100", s.formatCost(1.234), "$1.23")
  eq("formatCost 100 and above", s.formatCost(250.6), "$251")
  eq("currencyFor Chinese", s.currencyFor("zh-CN"), "CNY")
  eq("currencyFor other", s.currencyFor("en-US"), "USD")
  eq("currencyFor forced", s.currencyFor("en-US", "CNY"), "CNY")
  eq("formatMoney USD", s.formatMoney(1.234), "$1.23")
  eq("formatMoney CNY", s.formatMoney(1, "CNY", 7), "≈¥7.00")
  eq("formatMoney CNY cents", s.formatMoney(0.5, "CNY", 7), "≈¥3.50")
  eq("formatMoney zero", s.formatMoney(0, "CNY"), "≈¥0")
  eq("formatMoney falls back when the rate is unusable", s.formatMoney(1, "CNY", 0), "≈¥7.20")
  eq("formatMoney never shows a negative amount", s.formatMoney(-1), "$0")
  eq("formatPercent without a value", s.formatPercent(undefined), "—")
  eq("formatPercent rounds", s.formatPercent(12.6), "13%")
})

describe("time", () => {
  const now = new Date(2026, 10, 25, 15, 30, 5, 123).getTime()
  const parts = (at) => {
    const date = new Date(at)
    return [date.getMonth(), date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds()]
  }
  eq("startOfToday", parts(s.startOfToday(now)), [10, 25, 0, 0, 0, 0])
  eq("startOfMonth", parts(s.startOfMonth(now)).slice(0, 3), [10, 1, 0])
  it("localTimezone is a non-empty string", () => assert.ok(s.localTimezone().length > 0))
})

describe("context usage", () => {
  const first = { type: "assistant", tokens: { input: 1 } }
  const last = { type: "assistant", tokens: { input: 5 } }
  eq("last assistant with tokens", s.lastAssistantWithUsage([{ type: "user" }, first]), first)
  eq("ignores messages before the last completed compaction", s.lastAssistantWithUsage([first, { type: "compaction", status: "completed" }, { type: "assistant" }]), undefined)
  eq("unknown boundary finds nothing", s.lastAssistantWithUsage([first], "missing"), undefined)
  eq("stops at the boundary", s.lastAssistantWithUsage([first, { type: "user", id: "b" }, last], "b"), first)

  const messages = [
    { type: "assistant", tokens: { input: 100, output: 50 }, model: { providerID: "p", id: "m", modelID: "m2" } },
  ]
  eq("contextUsage matches the catalog by modelID", s.contextUsage(messages, [{ providerID: "p", id: "x", modelID: "m2", name: "Model X", limit: { context: 150 } }]), {
    tokens: 150,
    limit: 150,
    percent: 100,
    model: "Model X",
  })
  eq("contextUsage without a catalog", s.contextUsage(messages, undefined), { tokens: 150, limit: undefined, percent: undefined, model: "m2" })
  eq("contextUsage without messages", s.contextUsage([], []), undefined)
})

describe("daily stats and git", () => {
  const stats = s.dailyStats({
    tokens: { input: 10, output: 5 },
    cost: 0.5,
    sessions: 2,
    subagents: 1,
    prompts: 7,
    models: [
      { model: { providerID: "p", modelID: "m" }, tokens: { output: 3 }, cost: 0.25 },
      { model: { providerID: "q" }, cost: 0.1 },
    ],
  })
  eq("dailyStats", stats, {
    tokens: 15,
    cost: 0.5,
    sessions: 2,
    subagents: 1,
    prompts: 7,
    models: [
      { provider: "p", model: "m", tokens: 3, cost: 0.25 },
      { provider: "q", model: "?", tokens: 0, cost: 0.1 },
    ],
  })
  eq("dailyStats of nothing", s.dailyStats(undefined), { tokens: 0, cost: 0, sessions: 0, subagents: 0, prompts: 0, models: [] })
  eq("providerCost sums matching providers", s.providerCost(stats, /^p$/), 0.25)
  eq("providerCost without stats", s.providerCost(undefined, /x/), 0)
  eq("gitStats", s.gitStats([{ additions: 1, deletions: 2 }, { additions: 3 }], "main"), { branch: "main", files: 2, additions: 4, deletions: 2 })
  eq("gitStats of nothing", s.gitStats(undefined), { branch: undefined, files: 0, additions: 0, deletions: 0 })
})

describe("quota merge and age", () => {
  const previous = {
    deepseek: { label: "ds" },
    zhipuFive: undefined,
    zhipuWeek: { label: "wk" },
    minimaxFive: undefined,
    minimaxWeek: { label: "mmwk" },
    at: 1000,
    errors: [],
    status: { deepseek: "ok", zhipu: "ok", minimax: "ok", minimaxPayg: "ok" },
  }
  const failed = {
    deepseek: undefined,
    zhipuFive: undefined,
    zhipuWeek: undefined,
    minimaxFive: undefined,
    minimaxWeek: undefined,
    minimaxBalance: undefined,
    at: 3000,
    errors: ["e"],
    status: { deepseek: "error", zhipu: "error", minimax: "error", minimaxPayg: "error" },
  }
  // An answering provider is authoritative: a window it no longer reports
  // disappears instead of lingering from the last good answer.
  eq("mergeQuota keeps the last good value of a failed provider only", s.mergeQuota(previous, { deepseek: undefined, zhipuFive: { label: "5h" }, zhipuWeek: undefined, minimaxFive: { label: "mm5h" }, minimaxWeek: undefined, minimaxBalance: undefined, at: 2000, errors: ["x"], status: { deepseek: "error", zhipu: "ok", minimax: "ok", minimaxPayg: "ok" } }), {
    deepseek: { label: "ds" },
    zhipuFive: { label: "5h" },
    zhipuWeek: undefined,
    minimaxFive: { label: "mm5h" },
    minimaxWeek: undefined,
    minimaxBalance: undefined,
    at: 2000,
    errors: ["x"],
    status: { deepseek: "error", zhipu: "ok", minimax: "ok", minimaxPayg: "ok" },
  })
  eq("a fully failed refresh does not look fresh", s.mergeQuota(previous, failed).at, 1000)
  eq("no previous value to fall back on", s.mergeQuota(undefined, failed).at, undefined)
  eq("a line dropped by its failed provider does not count as fresh", s.mergeQuota(previous, { ...failed, minimaxWeek: { label: "w" }, at: 4000 }).at, 1000)

  const gone = { deepseek: "gone", zhipu: "gone", minimax: "gone", minimaxPayg: "gone" }
  eq("a gone provider drops its last good lines", s.mergeQuota(previous, { ...failed, status: gone }), {
    deepseek: undefined,
    zhipuFive: undefined,
    zhipuWeek: undefined,
    minimaxFive: undefined,
    minimaxWeek: undefined,
    minimaxBalance: undefined,
    at: undefined,
    errors: ["e"],
    status: gone,
  })
  eq("an unconfigured provider drops its last good lines", s.mergeQuota(previous, { ...failed, status: { deepseek: "none", zhipu: "none", minimax: "none", minimaxPayg: "none" } }).deepseek, undefined)
  eq("gone and failed providers are decided one by one", s.mergeQuota(previous, { ...failed, status: { deepseek: "gone", zhipu: "error", minimax: "none", minimaxPayg: "none" } }), {
    deepseek: undefined,
    zhipuFive: undefined,
    zhipuWeek: { label: "wk" },
    minimaxFive: undefined,
    minimaxWeek: undefined,
    minimaxBalance: undefined,
    at: 1000,
    errors: ["e"],
    status: { deepseek: "gone", zhipu: "error", minimax: "none", minimaxPayg: "none" },
  })

  const now = 1_000_000_000
  eq("ageText seconds", s.ageText(now - 5_000, now), "5s")
  eq("ageText minutes", s.ageText(now - 90_000, now), "2m")
  eq("ageText hours", s.ageText(now - 5_400_000, now), "2h")
  eq("ageText days", s.ageText(now - 172_800_000, now), "2d")
  eq("ageText of a future time", s.ageText(now + 5_000, now), "0s")
})

const ENV_NAMES = [
  "DEEPSEEK_API_KEY",
  "ZAI_API_KEY",
  "BIGMODEL_API_KEY",
  "ZHIPU_API_KEY",
  "ZHIPUAI_API_KEY",
  "GLM_API_KEY",
  "MINIMAX_API_KEY",
  "OC_TASKBAR_MINIMAX_URL",
  "OC_TASKBAR_MINIMAX_BALANCE_URL",
  "OC_TASKBAR_PAYG_LOW",
  "OC_TASKBAR_HIDE",
]

// Runs `run` with only the given provider keys in the environment, restoring it afterwards.
async function withEnv(values, run) {
  const saved = Object.fromEntries(ENV_NAMES.map((name) => [name, process.env[name]]))
  for (const name of ENV_NAMES) delete process.env[name]
  Object.assign(process.env, values)
  try {
    return await run()
  } finally {
    for (const name of ENV_NAMES) {
      if (saved[name] === undefined) delete process.env[name]
      else process.env[name] = saved[name]
    }
  }
}

const credentials = (entries) => ({ credential: { list: async () => entries } })

describe("provider keys", () => {
  it("prefers the active entry", () =>
    withEnv({}, async () => {
      const keys = await s.readProviderKeys(
        credentials([
          { integrationID: "deepseek", value: { type: "key", key: "inactive" } },
          { integrationID: "DeepSeek", active: true, value: { type: "key", key: "active" } },
        ]),
      )
      assert.equal(keys.deepseek, "active")
    }))

  it("uses a single un-flagged entry", () =>
    withEnv({}, async () => {
      const keys = await s.readProviderKeys(credentials([{ integrationID: "zai", value: { type: "key", key: "z1" } }]))
      assert.equal(keys.zhipu, "z1")
      assert.equal(keys.deepseek, undefined)
    }))

  it("falls back to the environment when several entries match and none is active", () =>
    withEnv({ ZAI_API_KEY: "from-env" }, async () => {
      const keys = await s.readProviderKeys(
        credentials([
          { integrationID: "zhipu-a", value: { type: "key", key: "a" } },
          { integrationID: "zhipu-b", value: { type: "key", key: "b" } },
        ]),
      )
      assert.equal(keys.zhipu, "from-env")
    }))

  it("ignores entries that are not keys and empty keys", () =>
    withEnv({}, async () => {
      const keys = await s.readProviderKeys(
        credentials([
          { integrationID: "deepseek", value: { type: "oauth" } },
          { integrationID: "zhipu", value: { type: "key", key: "" } },
        ]),
      )
      assert.equal(keys.deepseek, undefined)
      assert.equal(keys.zhipu, undefined)
    }))

  it("reads the environment when there is no client", () =>
    withEnv({ DEEPSEEK_API_KEY: "d", BIGMODEL_API_KEY: "b" }, async () => {
      assert.deepEqual(await s.readProviderKeys(undefined), { deepseek: "d", zhipu: "b", minimax: undefined, minimaxPayg: undefined })
    }))

  it("reads the environment when listing credentials fails", () =>
    withEnv({ GLM_API_KEY: "g" }, async () => {
      const keys = await s.readProviderKeys({ credential: { list: async () => { throw new Error("nope") } } })
      assert.equal(keys.zhipu, "g")
    }))

  it("uses the first environment variable that is set", () =>
    withEnv({ ZAI_API_KEY: "first", GLM_API_KEY: "second" }, async () => {
      assert.equal((await s.readProviderKeys(undefined)).zhipu, "first")
    }))

  it("prefers a MiniMax plan credential over an active pay-as-you-go one", () =>
    withEnv({}, async () => {
      const keys = await s.readProviderKeys(
        credentials([
          { integrationID: "minimax", active: true, value: { type: "key", key: "payg" } },
          { integrationID: "minimax-cn-coding-plan", value: { type: "key", key: "plan" } },
        ]),
      )
      assert.equal(keys.minimax, "plan")
    }))

  it("uses a single MiniMax entry and never one that is not a key", () =>
    withEnv({}, async () => {
      const single = await s.readProviderKeys(credentials([{ integrationID: "minimax-cn-coding-plan", value: { type: "key", key: "plan" } }]))
      assert.equal(single.minimax, "plan")
      const oauth = await s.readProviderKeys(credentials([{ integrationID: "minimax-cn-coding-plan", active: true, value: { type: "oauth" } }]))
      assert.equal(oauth.minimax, undefined)
    }))

  it("falls back to MINIMAX_API_KEY", () =>
    withEnv({ MINIMAX_API_KEY: "from-env" }, async () => {
      assert.equal((await s.readProviderKeys(undefined)).minimax, "from-env")
    }))

  it("leaves DeepSeek and Zhipu priority untouched", () =>
    withEnv({}, async () => {
      const keys = await s.readProviderKeys(
        credentials([
          { integrationID: "minimax-cn-coding-plan", active: true, value: { type: "key", key: "plan" } },
          { integrationID: "deepseek", value: { type: "key", key: "d1" } },
          { integrationID: "deepseek-eu", active: true, value: { type: "key", key: "d2" } },
          { integrationID: "zai", value: { type: "key", key: "z1" } },
          { integrationID: "zhipu-2", active: true, value: { type: "key", key: "z2" } },
        ]),
      )
      assert.equal(keys.deepseek, "d2")
      assert.equal(keys.zhipu, "z2")
    }))
})

const DEEPSEEK = "https://api.deepseek.com/user/balance"
const ZHIPU = "https://open.bigmodel.cn/api/monitor/usage/quota/limit"

// A fetch stand-in: answers each URL from `responses` and records every call.
function fakeFetch(responses) {
  const calls = []
  const impl = async (url, init) => {
    calls.push({ url, init })
    const respond = responses[url] ?? (() => ({ ok: false, status: 404, json: async () => ({}) }))
    return respond()
  }
  return { impl, calls }
}
const ok = (payload) => () => ({ ok: true, status: 200, json: async () => payload })
const fail = (status) => () => ({ ok: false, status, json: async () => ({}) })
const limit = (unit, number, fields) => ({ type: "CREDIT_LIMIT", unit, number, ...fields })

describe("quota", () => {
  it("parses the DeepSeek balance and prefers CNY", async () => {
    const fetch = fakeFetch({
      [DEEPSEEK]: ok({
        is_available: true,
        balance_infos: [
          { currency: "USD", total_balance: "5" },
          { currency: "CNY", total_balance: "110.5", topped_up_balance: "100", granted_balance: "10.5" },
        ],
      }),
    })
    const state = await s.fetchQuota({ deepseek: "k-d" }, { fetchImpl: fetch.impl, now: 1000 })
    assert.equal(state.deepseek.short, "💠 DS ¥110.50")
    assert.equal(state.deepseek.low, false)
    assert.equal(state.deepseek.at, 1000)
    for (const part of ["余额 ¥110.50", "可用 是", "充值 ¥100.00", "赠送 ¥10.50", "USD 5.00"]) assert.ok(state.deepseek.detail.includes(part))
    assert.equal(state.zhipuFive, undefined)
    assert.equal(state.errors.length, 0)
    assert.equal(fetch.calls.length, 1)
    assert.equal(fetch.calls[0].init.headers.Authorization, "Bearer k-d")
  })

  it("grades a DeepSeek balance: warn at 50 CNY, danger at 10 CNY", async () => {
    const line = async (total) => (await s.fetchQuota({ deepseek: "k" }, { fetchImpl: fakeFetch({ [DEEPSEEK]: ok({ balance_infos: [{ currency: "CNY", total_balance: total }] }) }).impl })).deepseek
    assert.equal((await line("50")).low, true)
    assert.equal(s.quotaLevel(await line("50")), 1)
    assert.equal((await line("10")).low, true)
    assert.equal(s.quotaLevel(await line("10")), 2)
    assert.equal((await line("50.01")).low, false)
    assert.equal((await line("10.01")).low, true)
    assert.equal(s.quotaLevel(await line("10.01")), 1)
  })

  it("grades a USD DeepSeek balance at the fallback rate", async () => {
    const line = async (total) =>
      (await s.fetchQuota({ deepseek: "k" }, { fetchImpl: fakeFetch({ [DEEPSEEK]: ok({ balance_infos: [{ currency: "USD", total_balance: total }] }) }).impl })).deepseek
    // 5 USD ≈ 36 CNY: warning; 1 USD ≈ 7.2 CNY: danger.
    assert.equal(s.quotaLevel(await line("5")), 1)
    assert.equal(s.quotaLevel(await line("1")), 2)
    assert.equal((await line("10")).low, false)
  })

  it("reports DeepSeek as unavailable", async () => {
    const state = await s.fetchQuota({ deepseek: "k" }, { fetchImpl: fakeFetch({ [DEEPSEEK]: ok({ is_available: false, balance_infos: [{ currency: "CNY", total_balance: "1" }] }) }).impl })
    assert.ok(state.deepseek.detail.includes("可用 否"))
  })

  it("records an empty DeepSeek balance as an error", async () => {
    const state = await s.fetchQuota({ deepseek: "k" }, { fetchImpl: fakeFetch({ [DEEPSEEK]: ok({ balance_infos: [] }) }).impl })
    assert.equal(state.deepseek, undefined)
    assert.deepEqual(state.errors, ["deepseek: empty balance"])
  })

  it("hides DeepSeek when the key is rejected", async () => {
    for (const status of [401, 403]) {
      const state = await s.fetchQuota({ deepseek: "k" }, { fetchImpl: fakeFetch({ [DEEPSEEK]: fail(status) }).impl })
      assert.equal(state.deepseek, undefined)
      assert.equal(state.status.deepseek, "gone", `HTTP ${status}`)
      assert.ok(state.errors.length === 1 && state.errors[0].startsWith("deepseek: gone: HTTP "))
    }
  })

  it("keeps DeepSeek through a transient HTTP failure", async () => {
    const state = await s.fetchQuota({ deepseek: "k" }, { fetchImpl: fakeFetch({ [DEEPSEEK]: fail(500) }).impl })
    assert.equal(state.status.deepseek, "error")
    assert.deepEqual(state.errors, ["deepseek: HTTP 500"])
  })

  it("parses the Zhipu 5-hour and weekly windows", async () => {
    const state = await s.fetchQuota(
      { zhipu: "k-z" },
      {
        fetchImpl: fakeFetch({
          [ZHIPU]: ok({
            code: 200,
            data: {
              limits: [
                limit(3, 5, { percentage: 42.5, currentValue: "1700", usage: "4000", nextResetTime: 1795590000000 }),
                limit(6, 1, { percentage: 91, currentValue: 91000, usage: 100000, nextResetTime: 1795600000000 }),
                { type: "OTHER", unit: 3, number: 5, percentage: 99 },
              ],
            },
          }),
        }).impl,
        now: 500,
      },
    )
    assert.equal(state.zhipuFive.short, "⚡ GLM 5h 43%")
    assert.equal(state.zhipuFive.percent, 42.5)
    assert.equal(state.zhipuFive.low, false)
    assert.equal(state.zhipuWeek.short, "周 91%")
    assert.equal(state.zhipuWeek.low, true)
    assert.equal(state.zhipuWeek.at, 500)
    assert.equal(state.errors.length, 0)
  })

  it("uses the displayed percentage for the low threshold", async () => {
    const state = await s.fetchQuota(
      { zhipu: "k" },
      {
        fetchImpl: fakeFetch({
          [ZHIPU]: ok({
            code: 200,
            data: {
              limits: [
                limit(3, 5, { percentage: 79.6, currentValue: 1, usage: 10 }),
                limit(6, 1, { percentage: 79.4, currentValue: 1, usage: 10 }),
              ],
            },
          }),
        }).impl,
      },
    )
    assert.equal(state.zhipuFive.short, "⚡ GLM 5h 80%")
    assert.equal(state.zhipuFive.low, true)
    assert.equal(state.zhipuWeek.short, "周 79%")
    assert.equal(state.zhipuWeek.low, false)
  })

  it("keeps the good window and notes the unusable one", async () => {
    const state = await s.fetchQuota(
      { zhipu: "k" },
      {
        fetchImpl: fakeFetch({
          [ZHIPU]: ok({
            code: 200,
            data: { limits: [limit(3, 5, { percentage: 42, currentValue: 1, usage: 10 }), limit(6, 1, { currentValue: 1, usage: 10 })] },
          }),
        }).impl,
      },
    )
    assert.equal(state.status.zhipu, "ok")
    assert.equal(state.zhipuFive?.percent, 42)
    assert.equal(state.zhipuWeek, undefined)
    assert.deepEqual(state.errors, ["zhipu: note percent missing (周)"])
  })

  it("takes Zhipu windows by position when unit and number differ", async () => {
    const state = await s.fetchQuota(
      { zhipu: "k" },
      {
        fetchImpl: fakeFetch({
          [ZHIPU]: ok({
            code: 200,
            data: { limits: [limit(9, 9, { percentage: 10, currentValue: 1, usage: 10 }), limit(9, 9, { percentage: 60, currentValue: 6, usage: 10 })] },
          }),
        }).impl,
      },
    )
    assert.equal(state.zhipuFive.short, "⚡ GLM 5h 10%")
    assert.equal(state.zhipuWeek.short, "周 60%")
    assert.equal(state.zhipuWeek.low, false)
  })

  it("records an unknown Zhipu code as a transient failure", async () => {
    const state = await s.fetchQuota({ zhipu: "k" }, { fetchImpl: fakeFetch({ [ZHIPU]: ok({ code: 1302 }) }).impl })
    assert.equal(state.zhipuFive, undefined)
    assert.equal(state.status.zhipu, "error")
    assert.deepEqual(state.errors, ["zhipu: code 1302"])
  })

  it("hides Zhipu on an authentication or expired-plan code", async () => {
    for (const code of [401, 1000, 1001, 1003, 1005, 1309, "401"]) {
      const state = await s.fetchQuota({ zhipu: "k" }, { fetchImpl: fakeFetch({ [ZHIPU]: ok({ code }) }).impl })
      assert.equal(state.status.zhipu, "gone", `code ${code}`)
      assert.ok(state.errors.length === 1 && state.errors[0].startsWith("zhipu: gone: code "))
    }
  })

  it("hides Zhipu when the answer carries no plan window", async () => {
    const state = await s.fetchQuota({ zhipu: "k" }, { fetchImpl: fakeFetch({ [ZHIPU]: ok({ code: 200, data: { limits: [] } }) }).impl })
    assert.equal(state.zhipuFive, undefined)
    assert.equal(state.zhipuWeek, undefined)
    assert.equal(state.status.zhipu, "gone")
    assert.ok(state.errors.length === 1 && state.errors[0].includes("CREDIT_LIMIT"))
  })

  it("lets each provider fail on its own", async () => {
    const state = await s.fetchQuota(
      { deepseek: "k-d", zhipu: "k-z" },
      {
        fetchImpl: fakeFetch({
          [DEEPSEEK]: ok({ balance_infos: [{ currency: "CNY", total_balance: "30" }] }),
          [ZHIPU]: fail(500),
        }).impl,
      },
    )
    assert.equal(state.deepseek.short, "💠 DS ¥30.00")
    assert.equal(state.zhipuFive, undefined)
    assert.deepEqual(state.errors, ["zhipu: HTTP 500"])
  })

  it("makes no request without keys", async () => {
    const fetch = fakeFetch({})
    assert.deepEqual(await s.fetchQuota({}, { fetchImpl: fetch.impl, now: 7 }), {
      deepseek: undefined,
      zhipuFive: undefined,
      zhipuWeek: undefined,
      minimaxFive: undefined,
      minimaxWeek: undefined,
      minimaxBalance: undefined,
      at: 7,
      errors: [],
      status: { deepseek: "none", zhipu: "none", minimax: "none", minimaxPayg: "none" },
    })
    assert.equal(fetch.calls.length, 0)
  })

  it("keeps the last good Zhipu window when the percentage is missing", async () => {
    const good = await s.fetchQuota({ zhipu: "k" }, { fetchImpl: fakeFetch({ [ZHIPU]: ok({ code: 200, data: { limits: [limit(3, 5, { percentage: 42.5, currentValue: 1, usage: 2 })] } }) }).impl })
    const bad = await s.fetchQuota({ zhipu: "k" }, { fetchImpl: fakeFetch({ [ZHIPU]: ok({ code: 200, data: { limits: [limit(3, 5, { currentValue: 1, usage: 2 })] } }) }).impl })
    assert.equal(bad.zhipuFive, undefined)
    assert.deepEqual(bad.errors, ["zhipu: percent missing"])
    const merged = s.mergeQuota(good, bad)
    assert.equal(merged.zhipuFive?.percent, 42.5)
    assert.equal(merged.at, good.at)
  })

  it("parses a Zhipu percentage given as a string", async () => {
    const state = await s.fetchQuota({ zhipu: "k" }, { fetchImpl: fakeFetch({ [ZHIPU]: ok({ code: 200, data: { limits: [limit(3, 5, { percentage: "42.5" })] } }) }).impl })
    assert.equal(state.zhipuFive?.percent, 42.5)
    assert.equal(state.errors.length, 0)
  })

  it("still shows a genuine 0% Zhipu window", async () => {
    const state = await s.fetchQuota({ zhipu: "k" }, { fetchImpl: fakeFetch({ [ZHIPU]: ok({ code: 200, data: { limits: [limit(3, 5, { percentage: 0 })] } }) }).impl })
    assert.equal(state.zhipuFive?.percent, 0)
    assert.equal(state.zhipuFive?.short, "⚡ GLM 5h 0%")
    assert.equal(state.errors.length, 0)
  })
})

const MINIMAX = "https://www.minimax.cn/v1/token_plan/remains"
// Close to the real M Plan response: percentages are *remaining*, `*_time` fields
// are epoch milliseconds, `remains_time` / `weekly_remains_time` are remaining
// durations in milliseconds, and the count fields are 0 (M Plan is percent-based).
const NOW = 1796374600000
const remains = (overrides = {}) => ({
  base_resp: { status_code: 0, status_msg: "success" },
  model_remains: [
    {
      model_name: "general",
      start_time: 1796374599451,
      end_time: 1796392599451,
      remains_time: 17999994,
      current_interval_total_count: 0,
      current_interval_usage_count: 0,
      current_interval_status: 1,
      current_interval_remaining_percent: 100,
      current_weekly_total_count: 0,
      current_weekly_usage_count: 0,
      weekly_start_time: 1796372093736,
      weekly_end_time: 1796976893736,
      weekly_remains_time: 602294279,
      current_weekly_status: 1,
      current_weekly_remaining_percent: 95,
      ...overrides,
    },
  ],
})

describe("MiniMax M Plan quota", () => {
  it("turns remaining percentages into used percentages", async () => {
    const fetch = fakeFetch({ [MINIMAX]: ok(remains()) })
    const state = await s.fetchQuota({ minimax: "k-m" }, { fetchImpl: fetch.impl, now: NOW })
    assert.equal(state.minimaxFive?.short, "🚀 MM 5h 0%")
    assert.equal(state.minimaxFive?.percent, 0)
    assert.equal(state.minimaxWeek?.short, "🚀 MM 周 5%")
    assert.equal(state.minimaxWeek?.percent, 5)
    assert.equal(state.minimaxWeek?.at, NOW)
    assert.ok(state.minimaxWeek?.detail.includes("周 已用 5%（剩余 95%）"))
    assert.ok(state.minimaxWeek?.detail.includes("重置"))
    assert.ok(!state.minimaxWeek?.detail.endsWith("—"))
    assert.equal(state.errors.length, 0)
    assert.equal(fetch.calls.length, 1)
    assert.equal(fetch.calls[0].init.headers.Authorization, "Bearer k-m")
    assert.equal(fetch.calls[0].init.headers["Content-Type"], "application/json")
  })

  it("raises the warning from the weekly window only", async () => {
    const state = await s.fetchQuota(
      { minimax: "k" },
      { fetchImpl: fakeFetch({ [MINIMAX]: ok(remains({ current_interval_remaining_percent: 0, current_weekly_remaining_percent: 15 })) }).impl, now: NOW },
    )
    assert.equal(state.minimaxFive?.percent, 100)
    assert.equal(state.minimaxFive?.low, false)
    assert.equal(state.minimaxWeek?.percent, 85)
    assert.equal(state.minimaxWeek?.low, true)
  })

  it("uses the displayed percentage for the weekly warning", async () => {
    const state = await s.fetchQuota(
      { minimax: "k" },
      { fetchImpl: fakeFetch({ [MINIMAX]: ok(remains({ current_weekly_remaining_percent: 20.4 })) }).impl, now: NOW },
    )
    assert.equal(state.minimaxWeek?.short, "🚀 MM 周 80%")
    assert.equal(state.minimaxWeek?.low, true)
    const quiet = await s.fetchQuota(
      { minimax: "k" },
      { fetchImpl: fakeFetch({ [MINIMAX]: ok(remains({ current_weekly_remaining_percent: 20.6 })) }).impl, now: NOW },
    )
    assert.equal(quiet.minimaxWeek?.short, "🚀 MM 周 79%")
    assert.equal(quiet.minimaxWeek?.low, false)
  })

  it("falls back to the legacy count fields when no percentage is present", async () => {
    const payload = remains({
      current_interval_remaining_percent: undefined,
      current_weekly_remaining_percent: undefined,
      current_interval_total_count: 200,
      current_interval_usage_count: 50,
      current_weekly_total_count: 1000,
      current_weekly_usage_count: 250,
    })
    const state = await s.fetchQuota({ minimax: "k" }, { fetchImpl: fakeFetch({ [MINIMAX]: ok(payload) }).impl, now: NOW })
    assert.equal(state.minimaxFive?.percent, 75)
    assert.equal(state.minimaxWeek?.percent, 75)
  })

  it("refuses a zero total and an out-of-range percentage", async () => {
    const zero = remains({ current_interval_remaining_percent: undefined, current_weekly_remaining_percent: undefined })
    const state = await s.fetchQuota({ minimax: "k" }, { fetchImpl: fakeFetch({ [MINIMAX]: ok(zero) }).impl, now: NOW })
    assert.equal(state.minimaxFive, undefined)
    assert.equal(state.minimaxWeek, undefined)
    assert.deepEqual(state.errors, ["minimax: no usable window"])
    const wild = remains({ current_interval_remaining_percent: 150, current_weekly_remaining_percent: -5 })
    const other = await s.fetchQuota({ minimax: "k" }, { fetchImpl: fakeFetch({ [MINIMAX]: ok(wild) }).impl, now: NOW })
    assert.deepEqual(other.errors, ["minimax: no usable window"])
  })

  it("reports an unknown base_resp status as a transient failure", async () => {
    const state = await s.fetchQuota({ minimax: "k" }, { fetchImpl: fakeFetch({ [MINIMAX]: ok({ base_resp: { status_code: 1002, status_msg: "rate limited" } }) }).impl, now: NOW })
    assert.equal(state.minimaxWeek, undefined)
    assert.equal(state.status.minimax, "error")
    assert.deepEqual(state.errors, ["minimax: code 1002"])
  })

  it("hides MiniMax when there is no active subscription or the key is refused", async () => {
    for (const code of [2062, 1016, 1003, 1004, 2049, "2062"]) {
      const state = await s.fetchQuota({ minimax: "k" }, { fetchImpl: fakeFetch({ [MINIMAX]: ok({ base_resp: { status_code: code } }) }).impl, now: NOW })
      assert.equal(state.minimaxWeek, undefined)
      assert.equal(state.status.minimax, "gone", `code ${code}`)
      assert.ok(state.errors.length === 1 && state.errors[0].startsWith("minimax: gone: code "))
    }
  })

  it("accepts a string status code and a body without base_resp", () => {
    const stringCode = s.minimaxLines({ ...remains(), base_resp: { status_code: "0" } }, NOW)
    assert.equal(stringCode.week?.percent, 5)
    const { base_resp: _ignored, ...bare } = remains()
    assert.equal(s.minimaxLines(bare, NOW).week?.percent, 5)
  })

  it("never reports a non-general model row", () => {
    assert.throws(
      () => s.minimaxLines({ model_remains: [{ model_name: "video", current_weekly_remaining_percent: 10 }] }, NOW),
      /no general model_remains \(saw: video\)/,
    )
    const general = s.minimaxLines({ model_remains: [{ model_name: "General", current_weekly_remaining_percent: 10 }] }, NOW)
    assert.equal(general.week?.percent, 90)
  })

  it("accepts second-based timestamps and durations", () => {
    const lines = s.minimaxLines(
      {
        model_remains: [
          {
            model_name: "general",
            current_interval_remaining_percent: 50,
            current_weekly_remaining_percent: 50,
            end_time: Math.floor((NOW + 3_600_000) / 1000),
            weekly_end_time: Math.floor((NOW + 86_400_000) / 1000),
            remains_time: 3_600,
            weekly_remains_time: 86_400,
          },
        ],
      },
      NOW,
    )
    assert.ok(!lines.five?.detail.endsWith("—"))
    assert.ok(!lines.week?.detail.endsWith("—"))
  })

  it("falls back to the remaining duration when the end time is missing", () => {
    const lines = s.minimaxLines(
      {
        model_remains: [
          {
            model_name: "general",
            current_interval_remaining_percent: 50,
            current_weekly_remaining_percent: 50,
            remains_time: 3_600_000,
            weekly_remains_time: 86_400_000,
          },
        ],
      },
      NOW,
    )
    assert.ok(!lines.five?.detail.endsWith("—"))
    assert.ok(!lines.week?.detail.endsWith("—"))
  })

  it("shows an unknown reset time instead of a bogus date", () => {
    const lines = s.minimaxLines(
      { model_remains: [{ model_name: "general", current_interval_remaining_percent: 50, current_weekly_remaining_percent: 50, end_time: 5, weekly_end_time: "not a date" }] },
      NOW,
    )
    assert.ok(lines.five?.detail.endsWith("重置 —"))
    assert.ok(lines.week?.detail.endsWith("重置 —"))
  })

  it("clamps float drift at the window edges", () => {
    const lines = s.minimaxLines(
      {
        model_remains: [
          {
            model_name: "general",
            current_interval_remaining_percent: 100.0000001,
            current_weekly_remaining_percent: -0.0000001,
          },
        ],
      },
      NOW,
    )
    assert.equal(lines.five?.percent, 0)
    assert.equal(lines.week?.percent, 100)
  })

  it("lets MiniMax fail on its own", async () => {
    const state = await s.fetchQuota(
      { deepseek: "k-d", minimax: "k-m" },
      {
        fetchImpl: fakeFetch({ [DEEPSEEK]: ok({ balance_infos: [{ currency: "CNY", total_balance: "30" }] }), [MINIMAX]: fail(401) }).impl,
        now: NOW,
      },
    )
    assert.equal(state.deepseek?.short, "💠 DS ¥30.00")
    assert.equal(state.minimaxWeek, undefined)
    assert.equal(state.status.deepseek, "ok")
    assert.equal(state.status.minimax, "gone")
    assert.ok(state.errors.length === 1 && state.errors[0].includes("minimax: gone"))
  })
})

describe("quota severity", () => {
  const line = (percent, low = Math.round(percent) >= 80) => ({ label: "x", short: "", detail: "", percent, low, at: NOW })
  const balance = (low) => ({ label: "DeepSeek", short: "", detail: "", low, at: NOW })
  eq("no line is normal", s.quotaLevel(undefined), 0)
  eq("a window that does not warn stays normal", s.quotaLevel(line(100, false)), 0)
  eq("a low window below 95% warns", s.quotaLevel(line(80)), 1)
  eq("a low window at 95% is danger", s.quotaLevel(line(95)), 2)
  eq("a low balance without a percentage is danger", s.quotaLevel(balance(true)), 2)
  eq("a healthy balance is normal", s.quotaLevel(balance(false)), 0)
  eq("the thresholds read the displayed percentage: 94.6% prints 95% and is danger", s.quotaLevel(line(94.6)), 2)
  eq("the thresholds read the displayed percentage: 79.6% prints 80% and warns", s.quotaLevel(line(79.6)), 1)
  eq("a window that prints 94% stays a warning", s.quotaLevel(line(94.4)), 1)
  eq("a wallet's own severity wins over the percent rule", s.quotaLevel({ ...balance(true), severity: 1 }), 1)
  eq("a danger wallet keeps danger", s.quotaLevel({ ...balance(true), severity: 2 }), 2)
})

describe("low provider count", () => {
  const line = (low) => ({ label: "x", short: "", detail: "", low, at: NOW })
  const state = (overrides) => ({ errors: [], status: { deepseek: "ok", zhipu: "ok", minimax: "ok" }, ...overrides })
  eq("nothing low", s.lowProviderCount(state({})), 0)
  eq("one per provider, not per window", s.lowProviderCount(state({ zhipuFive: line(true), zhipuWeek: line(true) })), 1)
  eq("the MiniMax 5-hour window never counts", s.lowProviderCount(state({ minimaxFive: line(true) })), 0)
  eq("two providers", s.lowProviderCount(state({ deepseek: line(true), minimaxWeek: line(true) })), 2)
  eq("all three providers", s.lowProviderCount(state({ deepseek: line(true), zhipuWeek: line(true), minimaxWeek: line(true) })), 3)
  eq("the MiniMax wallet is counted separately", s.lowProviderCount(state({ minimaxWeek: line(true), minimaxBalance: line(true) })), 2)
  eq("all four providers", s.lowProviderCount(state({ deepseek: line(true), zhipuWeek: line(true), minimaxWeek: line(true), minimaxBalance: line(true) })), 4)
})

describe("manual hide switch", () => {
  eq("nothing is hidden by default", [...s.hiddenProviders({})], [])
  eq("parses names, aliases and separators", [...s.hiddenProviders({ OC_TASKBAR_HIDE: "DeepSeek, GLM;mm zai" })].sort(), ["deepseek", "minimax", "minimaxPayg", "zhipu"])
  eq("ignores unknown names", [...s.hiddenProviders({ OC_TASKBAR_HIDE: "openai" })], [])
  eq("ignores inherited object properties", [...s.hiddenProviders({ OC_TASKBAR_HIDE: "constructor,toString,__proto__" })], [])

  it("skips the request for a hidden provider", async () => {
    const fetch = fakeFetch({
      [DEEPSEEK]: ok({ balance_infos: [{ currency: "CNY", total_balance: "30" }] }),
      [MINIMAX]: ok(remains()),
    })
    const state = await s.fetchQuota(
      { deepseek: "k-d", minimax: "k-m" },
      { fetchImpl: fetch.impl, now: NOW, env: { OC_TASKBAR_HIDE: "minimax" } },
    )
    assert.equal(state.status.minimax, "none")
    assert.equal(state.status.deepseek, "ok")
    assert.equal(state.minimaxWeek, undefined)
    assert.equal(fetch.calls.length, 1)
    assert.equal(fetch.calls[0].url, DEEPSEEK)
  })
})

describe("used 5-hour window", () => {
  const line = (percent) => ({
    label: "5h",
    short: `🚀 MM 5h ${Math.round(percent)}%`,
    detail: "",
    percent,
    low: false,
    at: NOW,
  })
  eq("hides a missing window", s.usedMinimaxFive(undefined), undefined)
  eq("hides an untouched window", s.usedMinimaxFive(line(0)), undefined)
  eq("hides a window that only rounds to zero", s.usedMinimaxFive(line(0.4)), undefined)
  eq("keeps a window that rounds to one percent", s.usedMinimaxFive(line(0.6)), line(0.6))
  eq("keeps a used window", s.usedMinimaxFive(line(5)), line(5))
})

describe("MiniMax endpoint", () => {
  eq("defaults to the official CN endpoint", s.minimaxUrl({}), MINIMAX)
  eq("accepts an https override", s.minimaxUrl({ OC_TASKBAR_MINIMAX_URL: "https://www.minimax.io/v1/token_plan/remains" }), "https://www.minimax.io/v1/token_plan/remains")
  eq("refuses a plain-http override", s.minimaxUrl({ OC_TASKBAR_MINIMAX_URL: "http://example.invalid/steal" }), MINIMAX)
  eq("ignores an unparseable override", s.minimaxUrl({ OC_TASKBAR_MINIMAX_URL: "not a url" }), MINIMAX)

  it("requests the override from the injected environment", async () => {
    const fetch = fakeFetch({ "https://www.minimax.io/v1/token_plan/remains": ok(remains()) })
    const state = await s.fetchQuota(
      { minimax: "k" },
      { fetchImpl: fetch.impl, now: NOW, env: { OC_TASKBAR_MINIMAX_URL: "https://www.minimax.io/v1/token_plan/remains" } },
    )
    assert.equal(state.status.minimax, "ok")
    assert.equal(fetch.calls[0].url, "https://www.minimax.io/v1/token_plan/remains")
  })

  it("requests the override", () =>
    withEnv({ OC_TASKBAR_MINIMAX_URL: "https://www.minimax.io/v1/token_plan/remains" }, async () => {
      const fetch = fakeFetch({ "https://www.minimax.io/v1/token_plan/remains": ok(remains()) })
      const state = await s.fetchQuota({ minimax: "k" }, { fetchImpl: fetch.impl, now: NOW })
      assert.equal(state.minimaxWeek?.percent, 5)
      assert.equal(fetch.calls[0].url, "https://www.minimax.io/v1/token_plan/remains")
    }))
})

const MINIMAX_BALANCE = "https://api.minimax.cn/account/query_balance"
const balancePayload = (overrides = {}) => ({
  base_resp: { status_code: 0, status_msg: "success" },
  available_amount: "123.45",
  cash_balance: "100.00",
  voucher_balance: "23.45",
  credit_balance: "0.00",
  owed_amount: "0.00",
  balance_alert_switch: false,
  balance_alert_threshold: "",
  ...overrides,
})

describe("MiniMax pay-as-you-go wallet", () => {
  it("parses the account balance into a wallet line", async () => {
    const fetch = fakeFetch({ [MINIMAX_BALANCE]: ok(balancePayload()) })
    const state = await s.fetchQuota({ minimaxPayg: "k-payg" }, { fetchImpl: fetch.impl, now: NOW })
    assert.equal(state.minimaxBalance?.short, "💰 MM ¥123.45")
    assert.equal(state.minimaxBalance?.low, false)
    assert.equal(state.status.minimaxPayg, "ok")
    assert.equal(state.status.minimax, "none")
    assert.equal(state.minimaxBalance?.at, NOW)
    for (const part of ["可用 ¥123.45", "现金 ¥100.00", "代金券 ¥23.45", "信用 ¥0.00", "欠费 ¥0.00"]) assert.ok(state.minimaxBalance.detail.includes(part))
    assert.equal(fetch.calls.length, 1)
    assert.equal(fetch.calls[0].init.headers.Authorization, "Bearer k-payg")
  })

  it("grades the wallet: warn at 50 CNY, danger at 10 CNY or with an owed amount", () => {
    const line = (overrides) => s.minimaxBalanceLine(balancePayload(overrides), NOW)
    eq("above the warning threshold", line({ available_amount: "50.01" }).low, false)
    eq("at the warning threshold", s.quotaLevel(line({ available_amount: "50" })), 1)
    eq("below the warning threshold", s.quotaLevel(line({ available_amount: "10.01" })), 1)
    eq("at the danger threshold", s.quotaLevel(line({ available_amount: "10" })), 2)
    eq("negative balance", s.quotaLevel(line({ available_amount: "-3.5" })), 2)
    eq("owed money is danger", s.quotaLevel(line({ owed_amount: "1.00" })), 2)
  })

  it("accepts numeric amounts and OC_TASKBAR_PAYG_LOW", () => {
    const line = s.minimaxBalanceLine(balancePayload({ available_amount: 30 }), NOW, { OC_TASKBAR_PAYG_LOW: "20,5" })
    assert.deepEqual(line.short, "💰 MM ¥30.00")
    assert.deepEqual(line.low, false)
    assert.deepEqual(s.paygThresholds({ OC_TASKBAR_PAYG_LOW: "20, 5" }), { warn: 20, danger: 5 })
    assert.deepEqual(s.paygThresholds({ OC_TASKBAR_PAYG_LOW: "50" }), { warn: 50, danger: 10 })
    assert.deepEqual(s.paygThresholds({ OC_TASKBAR_PAYG_LOW: "5,20" }), { warn: 50, danger: 10 })
    assert.deepEqual(s.paygThresholds({}), { warn: 50, danger: 10 })
    assert.deepEqual(s.paygLevel(50, { warn: 50, danger: 10 }), 1)
  })

  it("hides the wallet when the key is refused in the body (HTTP 200 + code 1004)", async () => {
    for (const code of [1004, "1016", 1003, 2049]) {
      const state = await s.fetchQuota(
        { minimaxPayg: "k" },
        { fetchImpl: fakeFetch({ [MINIMAX_BALANCE]: ok({ base_resp: { status_code: code, status_msg: "cookie is missing" } }) }).impl, now: NOW },
      )
      assert.deepEqual(state.minimaxBalance, undefined)
      assert.deepEqual(state.status.minimaxPayg, "gone")
      assert.ok(state.errors.length === 1 && state.errors[0].startsWith("minimaxPayg: gone: code "))
    }
  })

  it("does not hide the wallet on the plan-only 2062 code", async () => {
    const state = await s.fetchQuota(
      { minimaxPayg: "k" },
      { fetchImpl: fakeFetch({ [MINIMAX_BALANCE]: ok({ base_resp: { status_code: 2062, status_msg: "no subscription" } }) }).impl, now: NOW },
    )
    assert.deepEqual(state.status.minimaxPayg, "error")
    assert.deepEqual(state.errors, ["minimaxPayg: code 2062"])
  })

  it("keeps the wallet through an unknown body code, HTTP failure or a body without a balance", async () => {
    for (const response of [ok({ base_resp: { status_code: 1002 } }), fail(500), ok({ base_resp: { status_code: 0 } })]) {
      const state = await s.fetchQuota({ minimaxPayg: "k" }, { fetchImpl: fakeFetch({ [MINIMAX_BALANCE]: response }).impl, now: NOW })
      assert.deepEqual(state.minimaxBalance, undefined)
      assert.deepEqual(state.status.minimaxPayg, "error")
      assert.ok(state.errors.length === 1 && state.errors[0].startsWith("minimaxPayg: "))
    }
  })

  it("merges the wallet channel on its own", () => {
    const good = {
      deepseek: undefined,
      zhipuFive: undefined,
      zhipuWeek: undefined,
      minimaxFive: undefined,
      minimaxWeek: undefined,
      minimaxBalance: { label: "MiniMax PAYG", short: "💰 MM ¥123.45", detail: "", low: false, at: NOW },
      at: NOW,
      errors: [],
      status: { deepseek: "none", zhipu: "none", minimax: "none", minimaxPayg: "ok" },
    }
    const failed = { ...good, minimaxBalance: undefined, at: NOW + 5000, errors: ["minimaxPayg: HTTP 500"], status: { ...good.status, minimaxPayg: "error" } }
    const merged = s.mergeQuota(good, failed)
    assert.deepEqual(merged.minimaxBalance?.short, "💰 MM ¥123.45")
    assert.deepEqual(merged.at, NOW)
    const goneState = { ...good, minimaxBalance: undefined, at: NOW + 9000, errors: [], status: { ...good.status, minimaxPayg: "gone" } }
    assert.deepEqual(s.mergeQuota(good, goneState).minimaxBalance, undefined)
  })

  it("hides only the plan with mmplan and only the wallet with mmpayg", async () => {
    const fetch = fakeFetch({ [MINIMAX]: ok(remains()), [MINIMAX_BALANCE]: ok(balancePayload()) })
    const keys = { minimax: "k-plan", minimaxPayg: "k-payg" }
    const planHidden = await s.fetchQuota(keys, { fetchImpl: fetch.impl, now: NOW, env: { OC_TASKBAR_HIDE: "mmplan" } })
    assert.deepEqual(planHidden.status.minimax, "none")
    assert.deepEqual(planHidden.status.minimaxPayg, "ok")
    assert.deepEqual(planHidden.minimaxWeek, undefined)
    assert.ok(planHidden.minimaxBalance)
    assert.deepEqual(fetch.calls.length, 1)
    const paygHidden = await s.fetchQuota(keys, { fetchImpl: fetch.impl, now: NOW, env: { OC_TASKBAR_HIDE: "mmpayg" } })
    assert.deepEqual(paygHidden.status.minimax, "ok")
    assert.deepEqual(paygHidden.status.minimaxPayg, "none")
    assert.ok(paygHidden.minimaxWeek)
    assert.deepEqual(paygHidden.minimaxBalance, undefined)
    const bothHidden = await s.fetchQuota(keys, { fetchImpl: fetch.impl, now: NOW, env: { OC_TASKBAR_HIDE: "mm" } })
    assert.deepEqual(bothHidden.status.minimax, "none")
    assert.deepEqual(bothHidden.status.minimaxPayg, "none")
  })

  it("reads the balance endpoint override and refuses plain http", () => {
    assert.deepEqual(s.minimaxBalanceUrl({}), MINIMAX_BALANCE)
    assert.deepEqual(s.minimaxBalanceUrl({ OC_TASKBAR_MINIMAX_BALANCE_URL: "https://example.com/bal" }), "https://example.com/bal")
    assert.deepEqual(s.minimaxBalanceUrl({ OC_TASKBAR_MINIMAX_BALANCE_URL: "http://example.invalid/bal" }), MINIMAX_BALANCE)
  })
})

describe("MiniMax credential channels", () => {
  it("keeps the plan channel on plan credentials only", () =>
    withEnv({}, async () => {
      const keys = await s.readProviderKeys(credentials([{ integrationID: "minimax-cn", active: true, value: { type: "key", key: "payg" } }]))
      assert.deepEqual(keys.minimax, undefined)
      assert.deepEqual(keys.minimaxPayg, "payg")
    }))
  it("uses the pay-as-you-go credential for the wallet and the plan one for the plan when both exist", () =>
    withEnv({}, async () => {
      const keys = await s.readProviderKeys(
        credentials([
          { integrationID: "minimax-cn-coding-plan", active: true, value: { type: "key", key: "plan" } },
          { integrationID: "minimax-cn", active: true, value: { type: "key", key: "payg" } },
        ]),
      )
      assert.deepEqual(keys.minimax, "plan")
      assert.deepEqual(keys.minimaxPayg, "payg")
    }))
  it("prefers the first entry matching the plan regex when several plan credentials exist", () =>
    withEnv({}, async () => {
      const keys = await s.readProviderKeys(
        credentials([
          { integrationID: "minimax-cn-coding-plan", active: false, value: { type: "key", key: "plan-old" } },
          { integrationID: "minimax-cn-token-plan", active: true, value: { type: "key", key: "plan-new" } },
        ]),
      )
      assert.deepEqual(keys.minimax, "plan-old")
    }))
  it("uses the plan key for the wallet when no pay-as-you-go credential exists", () =>
    withEnv({}, async () => {
      const keys = await s.readProviderKeys(credentials([{ integrationID: "minimax-cn-coding-plan", value: { type: "key", key: "plan" } }]))
      assert.deepEqual(keys.minimax, "plan")
      assert.deepEqual(keys.minimaxPayg, "plan")
    }))
  it("falls back to MINIMAX_API_KEY for both channels", () =>
    withEnv({ MINIMAX_API_KEY: "env" }, async () => {
      const keys = await s.readProviderKeys(undefined)
      assert.deepEqual(keys.minimax, "env")
      assert.deepEqual(keys.minimaxPayg, "env")
    }))
})

describe("MiniMax subscription expiry", () => {
  it("treats an empty or foreign model_remains as gone, not as a transient error", async () => {
    for (const payload of [{ base_resp: { status_code: 0 }, model_remains: [] }, { model_remains: [{ model_name: "video", current_weekly_remaining_percent: 10 }] }]) {
      const state = await s.fetchQuota({ minimax: "k" }, { fetchImpl: fakeFetch({ [MINIMAX]: ok(payload) }).impl, now: NOW })
      assert.deepEqual(state.status.minimax, "gone")
      assert.deepEqual(state.minimaxWeek, undefined)
      assert.ok(state.errors.length === 1 && state.errors[0].includes("no general model_remains"))
    }
  })
  it("hides both windows once the end times are in the past", async () => {
    const past = NOW - 24 * 3_600_000
    const state = await s.fetchQuota(
      { minimax: "k" },
      { fetchImpl: fakeFetch({ [MINIMAX]: ok(remains({ end_time: past, weekly_end_time: past, remains_time: 1, weekly_remains_time: 1 })) }).impl, now: NOW },
    )
    assert.deepEqual(state.status.minimax, "gone")
    assert.deepEqual(state.minimaxFive, undefined)
    assert.deepEqual(state.minimaxWeek, undefined)
    assert.ok(state.errors.length === 1 && state.errors[0].includes("windows expired"))
  })
  it("drops one expired window but keeps a live one", () => {
    const past = NOW - 3_600_000
    const lines = s.minimaxLines(remains({ end_time: past }), NOW)
    assert.deepEqual(lines.five, undefined)
    assert.equal(lines.week?.percent, 5)
    const other = s.minimaxLines(remains({ weekly_end_time: past }), NOW)
    assert.ok(other.five)
    assert.deepEqual(other.week, undefined)
  })
  it("keeps a window through the 15 minute grace period", () => {
    const lines = s.minimaxLines(remains({ weekly_end_time: NOW - 10 * 60_000 }), NOW)
    assert.ok(lines.week)
  })
})

describe("cost split and model labels", () => {
  const today = {
    cost: 3,
    tokens: 0,
    calls: 0,
    models: [
      { provider: "deepseek", model: "deepseek-flash", tokens: 1, cost: 0.1 },
      { provider: "zhipuai-coding-plan", model: "glm-5.4", tokens: 1, cost: 0.2 },
      { provider: "minimax-cn-coding-plan", model: "MiniMax-M4", tokens: 1, cost: 0.6 },
      { provider: "minimax-cn", model: "MiniMax-M4", tokens: 1, cost: 0.4 },
    ],
  }
  eq("splits MiniMax plan and pay-as-you-go cost by provider", s.minimaxCostSplit(today), { plan: 0.6, payg: 0.4 })
  eq("handles a missing day", s.minimaxCostSplit(undefined), { plan: 0, payg: 0 })
  eq("shortens MiniMax model ids", s.shortModel({ providerID: "minimax-cn", id: "MiniMax-M4" }), "M4")
  eq("strips vendor namespaces", s.shortModel({ providerID: "zhipuai-coding-plan", id: "glm/glm-5.4" }), "GLM-5.4")
  eq("keeps other model ids", s.shortModel({ providerID: "deepseek", id: "deepseek-flash" }), "deepseek-flash")
  eq("no model", s.shortModel(undefined), undefined)
  eq("truncates a long model id to 13 code points plus ellipsis", s.shortModel({ providerID: "deepseek", id: "deepseek-flash-preview-123" }), "deepseek-flas…")
  eq("counts code points, not UTF-16 units: 14 code points with emoji stay whole", s.shortModel({ providerID: "deepseek", id: "ab😀cd😀ef😀gh😀ij" }), "ab😀cd😀ef😀gh😀ij")
  eq("truncates at 13 code points, not 13 UTF-16 units", s.shortModel({ providerID: "deepseek", id: "ab😀cd😀ef😀gh😀ijk" }), "ab😀cd😀ef😀gh😀i…")
  eq("keeps an emoji whole when it sits on the cut boundary", s.shortModel({ providerID: "deepseek", id: "abcdefghijkl😀mnop" }), "abcdefghijkl😀…")
  eq("plan channel tag", s.modelTag({ providerID: "minimax-cn-coding-plan", id: "MiniMax-M4", variant: "high" }), "M4#high·订阅")
  eq("payg channel tag", s.modelTag({ providerID: "minimax-cn", id: "MiniMax-M4", variant: "max" }, { lang: "en" }), "M4#max·payg")
  eq("no channel suffix for other providers", s.modelTag({ providerID: "zhipuai-coding-plan", id: "glm-5.4", variant: "max" }), "GLM-5.4#max")
  eq("falls back to the provider default effort", s.modelTag({ providerID: "minimax-cn", id: "MiniMax-M4" }, { fallbackVariant: "high" }), "M4#high·算力")
  eq("unknown effort is shown as -", s.modelTag({ providerID: "deepseek", id: "deepseek-flash" }), "deepseek-flash#-")
  eq("full reference includes agent", s.modelFull({ providerID: "minimax-cn", id: "MiniMax-M4", variant: "high" }, "builder"), "minimax-cn/MiniMax-M4#high · builder")
  eq("model line for a plan model", s.modelLine({ providerID: "zhipuai-coding-plan", id: "glm-5.4", variant: "max" }), "GLM-5.4 · max")
  eq("model line carries the MiniMax plan channel", s.modelLine({ providerID: "minimax-cn-coding-plan", id: "MiniMax-M4", variant: "high" }), "M4 · high · 订阅")
  eq("model line carries the MiniMax payg channel in English", s.modelLine({ providerID: "minimax-cn", id: "MiniMax-M4", variant: "high" }, { lang: "en" }), "M4 · high · payg")
  eq("model line uses the default effort", s.modelLine({ providerID: "minimax-cn", id: "MiniMax-M4" }, { fallbackVariant: "high" }), "M4 · high · 算力")
  eq("model line marks an unknown effort", s.modelLine({ providerID: "deepseek", id: "deepseek-flash" }), "deepseek-flash · -")
  eq("model line for no model", s.modelLine(undefined), undefined)
})
