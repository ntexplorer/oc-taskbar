# Changelog

All notable changes to this project are documented here. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Historical note: the `v0.1`–`v1.1.2` milestones predate consistent `package.json` version bumps (for example, the `v1.0` tag contains `"version": "0.0.1"`). Tag names follow the milestone names used in the project notes; `package.json` has been aligned from `v1.2.0` onward.

## [Unreleased]

## [1.9.1] - 2026-12-23

Maintenance release: nothing the plugin shows or does changes. It is internal refactoring, developer tooling and documentation.

### Added
- `scripts/probe.ps1`: the headless probe as a script. It starts the client, waits 14 seconds, cleans up only the processes it started, and prints one pass/fail verdict per check plus the number of leftover processes. It warns when the deployed copy differs from the repository, when a quota provider did not answer, or when another task finished during the probe; warnings do not change the exit code. It never echoes the probe log and does not print the day's cost or the quota error reasons, because this repository is public. Exit code 0 on pass, 1 on fail, 2 when the client could not be started or the script itself failed. It keeps the 10 newest probe log sets in the temp directory and deletes older ones.
- Unit tests for the language detection, shell-command classification and label helpers in `labels.ts` (`test/labels.test.mjs`, 284 tests), plus three `shortModel` cases with emoji; 459 tests in total.
- A `commit-msg` hook that rejects commit messages starting with a byte-order mark. Enable it with `git config core.hooksPath .githooks`.
### Changed
- The pure label helpers moved verbatim from `tui.tsx` into `labels.ts` (language detection, the zh/en text packs, shell-command classification, the shell and sub-agent labels). `tui.tsx` imports them; no behavior change.
- `AGENTS.md` is now a short resident layer of hard rules, commands and an index. Verified upstream facts, the history by version, workflow details and the handoff state moved to `docs/facts.md`, `docs/progress.md`, `docs/workflow.md` and `docs/handoff.md`.

## [1.9.0] - 2026-12-22
### Added
- **Pay-as-you-go wallets as their own group.** The sidebar usage card now separates **订阅 / Plans** (GLM 5-hour/weekly windows, MiniMax M Plan weekly/5-hour) from **算力 / Pay-as-you-go** (DeepSeek balance and the new MiniMax account balance, `💰 MM ¥…`, read from `api.minimax.cn/account/query_balance` with an ordinary pay-as-you-go key). Each group has a heading (`▌ 订阅` / `▌ 算力`) in plain base text (white in lucent-orng — the ─ rules, not color or bold, carry the grouping; bold is not visible with every terminal font, e.g. JetBrainsMono Nerd Font at a fixed Medium weight, and accent hues (action.primary.*, hue.interactive, syntax.type) were tried and rejected as either white, off-palette or visually unappealing), one vendor per line, indented, `wrapMode="none"`; an empty group's heading disappears. Thin muted `─` rules separate the top metrics from Plans, the last pay-as-you-go line from Git, and Git from the Background tasks header; Plans and Pay-as-you-go stay adjacent with no rule between them. When Git is hidden the rule falls between the quota block and the Background tasks header instead, and a rule hides when there are no modules above it.
- **Unified wallet rule for DeepSeek and MiniMax**: yellow at or below ¥50, red at or below ¥10 or with money owed; `OC_TASKBAR_PAYG_LOW=50,10` overrides the thresholds. `OC_TASKBAR_MINIMAX_BALANCE_URL` overrides the balance endpoint (https only). `OC_TASKBAR_HIDE` gained `mmplan` (M Plan only) and `mmpayg` / `mmbalance` (wallet only); `minimax` / `mm` hide both channels.
- **Live model + effort on task rows** (`GLM-5.4 · max`, `M4 · high · 订阅`): the main session and every subagent are labeled from `session.step.started` as soon as a step starts, without opening the tab or waiting for completion; `session.model.selected` / `session.agent.selected` keep it current. The label sits on a second, flush-left muted line under the title so the narrow sidebar does not squeeze the title with a suffix; the title line is truncated by the host to the actual sidebar width (single truncation, no manual slice). The 30-second completion trail rows omit the model line. MiniMax rows add the channel (`订阅` / `算力`) because both providers serve the same model id. The expanded row shows `provider/model#variant · agent`. Resolution falls back to `session.model` / `session.agent`, the agent's configured model, and the catalog default effort (`experimental.defaultVariant`); an unknown effort is shown as `-`. The usage card gained a `🔮 模型` row (toggleable in `/statusline`, now an independent pref) and `/quota` a `模型` line. Model events are observable in the probe file (`model events subscribed`, first resolved `model event session=… provider/id#variant`); value-compared snapshots keep steps with the same model from recomputing every row.
- `minimaxCostSplit`, `minimaxBalanceLine`, `minimaxBalanceUrl`, `paygThresholds`, `paygLevel`, `shortModel`, `modelTag`, `modelLine`, `modelFull` in `statusline.ts`, with unit tests (172 tests in total).
### Changed
- MiniMax credential lookup is split into two channels: the M Plan endpoint only accepts a plan credential (`…coding-plan` / `…token-plan`) plus `MINIMAX_API_KEY`, never a pay-as-you-go key (it could read another account's subscription, and removing the plan credential now hides the plan); the wallet prefers the pay-as-you-go credential, then the plan one, then `MINIMAX_API_KEY`.
- `/quota` is grouped into 订阅套餐 / 算力按量 and MiniMax cost is split by provider: the plan provider is labeled 「订阅内」, the pay-as-you-go provider (`minimax-cn`) gets its own 「算力」 line — previously both were lumped together and labeled as included whenever a plan window existed.
- The footer low-quota count now also counts a low pay-as-you-go wallet (DeepSeek and MiniMax each count once; MiniMax's plan and wallet count separately).
### Fixed
- An M Plan that has ended now disappears reliably: a `model_remains` without a `general` window is treated as gone instead of a transient error (sticky last-good used to keep the expired plan on screen forever), and windows whose reset time is more than 15 minutes in the past are dropped (a single expired window is hidden, both expired = gone). The pay-as-you-go group is unaffected.
- The MiniMax plan and wallet channels merge independently, so a transient failure in one never clears the other.
- Hidden providers now explain themselves: gone reasons are recorded in `state.errors` (`<provider>: gone: …`) and therefore in the probe line, instead of a bare `gone`.
- The wallet no longer treats body code `2062` ("no active subscription", plan-only) as a rejection — a pay-as-you-go wallet holding real money is not hidden by it.
- An inverted `OC_TASKBAR_PAYG_LOW` (e.g. `5,20`) falls back to the default `50,10` instead of painting every balance red.
- Task rows carry `wrapMode="none"` and `truncate` so the title and the new model line never wrap or overflow the narrow sidebar. Very narrow sidebars can still clip a long model line (e.g. `deepseek-flash · -`).
- Today's `/quota` line no longer labels the plan provider's spend 「订阅内」 when the plan endpoint is gone/none/error; it shows a neutral `MiniMax ¥…` line instead.

## [1.8.0] - 2026-12-11

### Added
- Providers whose subscription has expired or been cancelled — or whose key is rejected — are no longer shown in the sidebar, the footer or `/quota`. Each provider now carries a status (`ok`, `none`, `gone`, `error`) and only a definitive answer hides it: HTTP 401/403; MiniMax `2062` / `1016` / `1003` / `1004` / `2049`; Zhipu `401` / `1000` / `1001` / `1003` / `1005` / `1309` or a response without plan windows. Transient failures (timeout, 5xx, unknown error code) still keep the last good value, and a hidden provider returns by itself at the next refresh (5 minutes, or `/quota`). DeepSeek is a balance, not a subscription, so it is hidden only when its key is rejected.
- `OC_TASKBAR_HIDE=deepseek,zhipu,minimax` hides providers by hand (aliases: `ds`, `glm`, `zai`, `bigmodel`, `mm`).
- `quotaLevel`, `lowProviderCount` and `hiddenProviders` in `statusline.ts`, with unit tests for the new rules (124 tests in total).

### Changed
- The footer low-quota warning is now a count per provider — `⚠ 配额 N` / `⚠ quota N` — instead of one badge per window; GLM's two windows together count once. The footer text no longer wraps (`wrapMode="none"`, like every built-in footer text).
- An answering provider is authoritative: a window it no longer reports is dropped instead of being kept from the last good answer.

### Fixed
- The GLM weekly window no longer stays white when it is close to its limit. The sidebar colored both windows with the 5-hour percentage; every window is now colored on its own (yellow from 80% used, red from 95%; the MiniMax 5-hour window stays uncolored).

### Documentation
- Both READMEs describe the per-window colors, the hidden-provider rules and `OC_TASKBAR_HIDE`. Two of the codes come from documentation rather than from an observed response: Zhipu `1309` is documented for the chat API, and MiniMax `2062` is a third-party report.

## [1.7.0] - 2026-12-04

### Added
- MiniMax M Plan quota: the sidebar shows the weekly window (`🚀 MM 周 N%`); the 5-hour window appears — in the sidebar and in `/quota` alike — only once that window has actually been used, because M4 spends the weekly window only. `/quota` lists used/remaining percentages and reset times, marks the MiniMax share of today's and this month's spend as included in the plan — only when the subscription endpoint actually answered, so a pay-as-you-go key is never labelled that way — and adds an M Plan note. Totals are unchanged.
- Footer low-quota warning for the MiniMax weekly window (`🚀N%` at ≥80% used).
- `OC_TASKBAR_MINIMAX_URL` overrides the MiniMax quota endpoint (https only; plain HTTP is ignored). The default is the official CN endpoint `https://www.minimax.cn/v1/token_plan/remains`.
- Unit tests for `statusline.ts` (`test/statusline.test.mjs`, built on `node:test`, no dependencies) and an `npm test` script; 95 tests.

### Fixed
- A GLM window whose `percentage` was missing or non-numeric showed `0%`, which made an exhausted window look untouched. Such a window is now dropped, the last good value is kept, and the error reads `zhipu: percent missing` instead of `no CREDIT_LIMIT`. Numeric strings still parse, and a real `0` still shows `0%`.
- The GLM weekly row no longer disappears when the 5-hour window is missing.
- The footer now shows every low-quota warning — low DeepSeek balance, both GLM windows and the MiniMax weekly window — instead of only the first one; the GLM weekly window was never checked before.
- A MiniMax 5-hour window that rounds to `0%` used no longer appears in the sidebar or in `/quota`; both read the same helper for the rule.
- Remaining percentages with floating-point drift at the edges are clamped instead of dropping the window, and the `no general model_remains` error now names the rows it saw.

### Documentation
- Verified against opencode 2.4.1: a source comparison with 2.3.0 found no breaking changes for the plugin, and the baseline (bundle check, unit tests, headless probe) passes. A short real-TUI check on 2.4.1 (sidebar, footer line, tab switching, task completion) passed as well.
- Both READMEs document the MiniMax credential lookup (a plan credential wins over an active pay-as-you-go entry), the three hosts quota keys are sent to, and `OC_TASKBAR_MINIMAX_URL`.

## [1.6.3] - 2026-11-14

### Changed
- Completion trail shortened from 60 seconds to 30 seconds for shells, subagents, root sessions and terminals.

### Documentation
- English README is now the default; full Chinese translation at `README.zh-CN.md`.
- Added `assets/banner.svg` and `assets/banner.zh-CN.svg`.
- Added this changelog and release history; historical tags `v0.1`–`v1.6.2` are annotated and published as historical releases.
- Added repository/homepage/bugs/keywords metadata to `package.json`; no `main`/`exports` entry was added.

## [1.6.2] - 2026-11-14

### Changed
- The `🤖` suffix in the session usage line now counts only **running** child sessions; tokens and cost remain cumulative for the whole family.
- `/statusline` uses a local draft and awaits persistence, so check marks stay in sync during rapid toggles.
- DeepSeek quota label now reads `💠 DS ¥…`.

## [1.6.1] - 2026-11-14

### Fixed
- Sidebar crash `s.money is not a function`: `money` lives on the task store, while `StatusCard` was reading it from the nested `status` object. It now reads `props.tasks.money` with a USD fallback for older hot-reload stores.

## [1.6.0] - 2026-11-14

### Added
- CNY display for Chinese UI (`≈¥`), live USD/CNY rate (6-hour refresh, cached, fallback 7.2), `/quota` shows both currencies and the rate, `OC_TASKBAR_USD_CNY` override.
- Active-instance generation guard (`globalThis.__ocTaskbarInstance`) so stale hot-reload stores stop polling and notifying.

### Changed
- Notifications are blurred-only and coalesced into one message per 2-second window.
- Subagent/root completion sounds are left to the built-in `opencode.notifications`; shell/terminal waves play at most one `done` sound.

## [1.5.1] - 2026-11-14

### Fixed
- Plugin slash commands were invisible in the autocomplete menu because the keymap layer defaulted to `base` mode while autocomplete pushes its own mode. The layer now uses `mode: "global"`, restoring `/quota`, `/statusline` and `/completed`.

## [1.5.0] - 2026-11-14

### Changed
- Adapted to opencode 2.3.0 background subagents: normal completion is detected as a running job **generation** disappearing; `✅` trail and one notification.
- Completed-but-unconsumed job rows are now only the "delivery stuck" inbox (`🎫 Unacked`), not every completion.
- `jobChildHistory` uses a 5-minute window instead of suppressing direct child-session follow-ups forever.
- Built-in Context card disable moved from `opencode.jsonc` to the TUI config `cli.json`.

## [1.4.0] - 2026-11-14

### Added
- Persistent completed-job ledger for Issue #1, with `🎫 Unacked (N)`, `/completed` management and a second notification channel.
- Usage statusline: Context, session cost/tokens, today's totals, DeepSeek balance, GLM windows and git stats; `/statusline` and `/quota` commands.

## [1.3.0] - 2026-11-06

### Fixed
- Shells running in other locations (project directories, worktrees, workspace IDs) were invisible because the client only reads the default bucket. The plugin now maintains a location registry, subscribes to raw `shell.*` events and reconciles each location.

## [1.2.1] - 2026-10-28

### Fixed
- Removed `main`/`exports` from `package.json`; opencode 2.2.0 treated the root export as a server entry and tried to import the TUI JSX (crash `Cannot find package 'react'`). The plugin falls back to the conventional `tui.tsx` entry.

## [1.2.0] - 2026-10-26

### Added
- Fourth channel: busy root sessions (`💬 + title`), including foreground tools and stalled MCP calls. The current tab is dimmed and does not notify; other tabs get the full trail/notification treatment.
- `notifyRoot` storage switch.
- 60-second fallback poll covers root families after reconnect.

## [1.1.2] - 2026-10-26

### Fixed
- After an SSE reconnect, the host did not re-read shells, so running shells could disappear from the sidebar. The plugin resyncs shells, terminals, root families and fallback hydration on `server.connected`, plus a 60-second safety poll; ghost rows are healed by the full replacement.

## [1.1.1] - 2026-10-23

### Fixed
- Running rows were not clickable: `labelCache` was replaced on every event, rebuilding the `<For>` row and resetting `expanded`; cached labels are now reused after `stable()` comparison.
- Click handling uses `onMouseDown` (the OpenTUI-supported event).
- Fallback labels filter out command fragments (for example PowerShell snippets from other sessions) and show `💻 background command`.

## [1.1.0] - 2026-10-23

### Added
- Human-readable task labels: shell command pattern classification, semantic emoji, subagent title cleanup and keyword icons.
- Automatic UI language from the root-session title (`OC_TASKBAR_LANG=zh|en` forced).
- Footer badge uses the same emoji style; footer-only language hydration.

## [1.0.1] - 2026-10-23

### Fixed
- Sidebar state reset when switching tabs: slot input changes destroyed and rebuilt the component. Task tracking now lives in a module-level `createRoot` store; the component is a pure view.
- Adversarial-review hardening: sticky last-good reads, event-subscription cleanup, narrow-terminal subagent hydration.

## [1.0] - 2026-10-23

### Added
- Live counts for running shells, subagents and terminals.
- Task detail list (click to expand), completion trail (60 seconds at the time), completion notifications, and a compact `prompt.footer` badge.
- Fixed zero-count root causes: lazy client data requires an explicit initial `sync()`, and `onMount` never fires for slotted components.

## [0.1] - 2026-10-22

### Added
- Initial prototype: claim `sidebar.content` and render a task badge.
- API notes covering the TUI plugin slot system, built-in feature plugins and data sources.

[unreleased]: https://github.com/ntexplorer/oc-taskbar/compare/v1.8.0...HEAD
[1.9.0]: https://github.com/ntexplorer/oc-taskbar/releases/tag/v1.9.0
[1.8.0]: https://github.com/ntexplorer/oc-taskbar/releases/tag/v1.8.0
[1.7.0]: https://github.com/ntexplorer/oc-taskbar/releases/tag/v1.7.0
[1.6.3]: https://github.com/ntexplorer/oc-taskbar/releases/tag/v1.6.3
[1.6.2]: https://github.com/ntexplorer/oc-taskbar/releases/tag/v1.6.2
[1.6.1]: https://github.com/ntexplorer/oc-taskbar/releases/tag/v1.6.1
[1.6.0]: https://github.com/ntexplorer/oc-taskbar/releases/tag/v1.6.0
[1.5.1]: https://github.com/ntexplorer/oc-taskbar/releases/tag/v1.5.1
[1.5.0]: https://github.com/ntexplorer/oc-taskbar/releases/tag/v1.5.0
[1.4.0]: https://github.com/ntexplorer/oc-taskbar/releases/tag/v1.4.0
[1.3.0]: https://github.com/ntexplorer/oc-taskbar/releases/tag/v1.3.0
[1.2.1]: https://github.com/ntexplorer/oc-taskbar/releases/tag/v1.2.1
[1.2.0]: https://github.com/ntexplorer/oc-taskbar/releases/tag/v1.2.0
[1.1.2]: https://github.com/ntexplorer/oc-taskbar/releases/tag/v1.1.2
[1.1.1]: https://github.com/ntexplorer/oc-taskbar/releases/tag/v1.1.1
[1.1.0]: https://github.com/ntexplorer/oc-taskbar/releases/tag/v1.1.0
[1.0.1]: https://github.com/ntexplorer/oc-taskbar/releases/tag/v1.0.1
[1.0]: https://github.com/ntexplorer/oc-taskbar/releases/tag/v1.0
[0.1]: https://github.com/ntexplorer/oc-taskbar/releases/tag/v0.1
