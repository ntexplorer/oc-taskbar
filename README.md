<div align="center">
  <img src="assets/banner.svg?v=2" alt="oc-taskbar — task monitor and usage statusline for the OpenCode V2 TUI" width="100%">
</div>

<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/ntexplorer/oc-taskbar/releases/latest"><img src="https://img.shields.io/github/v/release/ntexplorer/oc-taskbar?style=flat-square&sort=semver" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/ntexplorer/oc-taskbar?style=flat-square" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/OpenCode-2.3.0%2B-0ea5e9?style=flat-square" alt="OpenCode 2.3.0+">
  <img src="https://img.shields.io/badge/TypeScript-SolidJS-3178c6?style=flat-square" alt="TypeScript + SolidJS">
  <img src="https://img.shields.io/badge/platform-Windows%20verified-0078d4?style=flat-square" alt="Windows verified">
</p>

> **See every background task in your OpenCode TUI — and know what it costs.**
>
> oc-taskbar keeps running subagents, background shells and terminals visible in the sidebar, adds a compact usage statusline (context, session spend, today's spend, provider quota, git state), and turns "is it safe to close the lid?" into a glance instead of a guess.

## Why

OpenCode V2 moved work into real background tasks. The UI can look idle while subagents, shells or terminals are still running. The built-in task panel is a keypress away, and the built-in context card only covers the current session. oc-taskbar puts the live state and the numbers that matter on screen at all times.

- **No more silent background work.** Running shells, subagents, root sessions and persistent terminals are tracked across tabs and locations.
- **A completion trail you can trust.** Finished work stays visible for 30 seconds; the footer keeps a compact count when the sidebar is closed.
- **Spend without surprises.** Context usage, session cost, today's cost across all projects, provider quota and git changes in one card.
- **Quiet by design.** Notifications appear only when the TUI is blurred, and completions within 2 seconds are merged into one message.
- **Local-first.** No server changes, no npm install, no data leaves your machine. Provider keys are used in memory only.

## Features

| | |
|---|---|
| **Task monitor** | Live rows for background subagents, shells, persistent terminals and other root sessions. Model-driven rows show model and effort live (`· M4#high·订阅`). Click a row to expand the raw command or full reference. |
| **Readable labels** | Commands are classified into semantic labels with emoji (`🧪 Running tests`, `🔨 Building`, `📦 Installing`, `💾 Committing`, …). Subagent titles are shown as written. |
| **Cross-location** | Shells are reconciled per `location`, so other project directories and worktrees are included — not just the default bucket. |
| **Completion trail** | `✅ … · done` for 30 seconds after a task ends. A resumed session does not produce duplicate rows. |
| **Usage statusline** | Context usage, session cost/tokens, today's cost/tokens, the active model and effort, **plans** (GLM 5-hour/weekly, MiniMax M Plan weekly/5-hour) and **pay-as-you-go** (DeepSeek and MiniMax balances) as two groups, and git branch/file stats. |
| **Automatic language** | Chinese UI for CJK root-session titles, English otherwise; override with `OC_TASKBAR_LANG`. |
| **Bilingual docs** | This README in English; full Chinese version at [README.zh-CN.md](README.zh-CN.md). |

## Requirements

- **opencode 2.3.0+** (the background-subagent job model is 2.3.0+; older 2.x may work but is not supported).
- The TUI plugin loads from `<config>/plugins/oc-taskbar` — no npm install and no `node_modules` are needed.
- Persistent terminals require the host's `persistentPty` capability; the channel is skipped gracefully otherwise.
- Verified on **Windows**; macOS/Linux should work (POSIX install instructions below) but are not yet verified.

## Install

### 1. Get the source

```bash
git clone https://github.com/ntexplorer/oc-taskbar.git
```

### 2. Copy it into the TUI plugin directory

**Windows (PowerShell):**

```powershell
robocopy .\oc-taskbar "$env:USERPROFILE\.config\opencode\plugins\oc-taskbar" /MIR /XD .git
```

**macOS / Linux:**

```bash
mkdir -p ~/.config/opencode/plugins/oc-taskbar
rsync -a --delete --exclude .git ./oc-taskbar/ ~/.config/opencode/plugins/oc-taskbar/
```

Restart the TUI. The plugin is discovered from the directory (no `main`/`exports` field is required — in fact, adding them breaks the server entrypoint on some 2.2+ builds).

### 3. Disable the built-in Context card (recommended)

The built-in Context card duplicates the `🧠 Context` line. TUI built-ins are configured in `~/.config/opencode/cli.json` (not `opencode.jsonc`, which is server-side). Add:

```json
"plugins": ["-opencode.sidebar.context"]
```

Keep other entries if the file already has a `plugins` array. The `-` prefix disables that built-in. Restart if the change does not hot-reload.

## Usage

### Task area

The **📋 Background tasks** card shows one row per running unit:

- `🧪 Running tests`, `🔨 Building project`, `📦 Installing dependencies`, `💾 Committing`, `🔍 Searching`, `📂 Copying · <file>`, `📖 Viewing changes`, `💻 Running <command>` for shells
- `🔍 Exploring`, `🔧 Fixing`, `✍️ Implementing`, `🧐 Reviewing`, … for subagents (from their task description)
- `🖥️ Terminal` for persistent terminals
- `💬 <session title>` for other root sessions that are busy

The **current tab's** root-session row is dimmed and does not notify; other sessions get the full treatment. Finished rows become `✅ … · done` for 30 seconds. The footer shows `🏃N +M✅` when the sidebar is collapsed.

Main-session and subagent rows show the model and effort they are using on a second muted line directly under the title, flush left (e.g. `GLM-5.4 · max`; both MiniMax channels serve the same model id, so they add ` · 订阅` or ` · 算力`). The first line keeps the full sidebar width for the title and truncates to fit. The data comes from `session.step.started`, so it appears **when a step starts** — no need to open the subagent's tab or wait for it to finish — and `session.model.selected` / `session.agent.selected` update it immediately. Clicking the row still expands the full `provider/model#variant · agent` reference.

### Subagent completion (opencode 2.3.0+)

When a subagent goes idle, opencode delivers its report to the parent and deletes the durable job row almost immediately. oc-taskbar detects the running **generation** disappearing, paints the 30-second trail and sends **one** notification. `🎫 Unacked (N)` is only for reports whose delivery is stuck (a completed-but-unconsumed job row that persists): the entry is kept in local storage across restarts, clicking it opens the child session, and `/completed` manages the list (`m` ack, `o` open, `a` ack all; `/completed all` clears).

### Commands

| Command | What it does |
|---|---|
| `/statusline` | Toggle Context / session / today / model / quota / git / footer sections. Preferences persist. |
| `/quota` | Plans / pay-as-you-go details, the active model, today/month totals in CNY + USD (MiniMax split into plan and pay-as-you-go lines), current FX rate, context and git state; forces a refresh. |
| `/completed` | Manage stuck-report entries (`m` / `o` / `a`). |
| `/completed all` | Ack every stuck-report entry. |

### Usage card

- **🧠 Context** — context used / limit / percent from the latest assistant message; yellow at ≥80%, red at ≥95%.
- **💬 Session** — family token total and `session.cost`; the `🤖` suffix counts **currently running** child sessions only (tokens/cost remain cumulative).
- **📅 Today** — `session.stats` since local midnight, across **all projects and sessions** on this machine, including subagents; refreshed every 60 seconds and resets at midnight.
- **🔮 Model** — the model and effort the active session is about to use or is using (e.g. `M4#high·订阅`), shown even while idle.
- **Plans** (heading `▌ 订阅` in plain base text — white in lucent-orng — one vendor per line) — GLM Coding Plan 5-hour/weekly windows and the MiniMax M Plan weekly window (`🚀MM 周 N%`, plus the 5-hour window once it has been used). Percentages are **used**; `/quota` shows used and remaining plus the reset time. The MiniMax 5-hour window appears in both the sidebar and `/quota` only once something has actually used it, because M4 consumes the weekly window only.
- **Pay-as-you-go** (heading `▌ 算力` in plain base text — white in lucent-orng — one vendor per line) — DeepSeek balance (`💠 DS ¥…`) and MiniMax account balance (`💰 MM ¥…`, read from `api.minimax.cn/account/query_balance` with an ordinary pay-as-you-go key). `/quota` prints the breakdown (MiniMax: available = cash + voucher + credit − owed). A balance at or below ¥50 turns yellow, at or below ¥10 or with money owed turns red; `OC_TASKBAR_PAYG_LOW` overrides the pair.
- **Per-window / per-balance colors** — every subscription window is colored on its own: yellow from 80% used, red from 95%; wallets follow the ¥50 / ¥10 rule; the MiniMax 5-hour window is informational and never colored. A window at 95% is red even when the other window of the same provider is still below 80%.
- **Module separators** — thin muted `─` rules separate the top metrics (ending with Model) from Plans, the last pay-as-you-go line from Git, and Git from the Background tasks header; Plans and Pay-as-you-go stay adjacent with no rule between them. When Git is hidden, the rule moves between the quota block (or top metrics) and the Background tasks header; a rule appears only when there is something above it. Very narrow sidebars can clip a long model line.
- **Expired or cancelled subscriptions disappear** — a provider that reports no active subscription, whose key is rejected (MiniMax signals this in `base_resp.status_code`, even on HTTP 200), whose `model_remains` has no `general` window, or whose window reset times are more than 15 minutes in the past, is not shown anywhere: the sidebar's `订阅` heading and lines, the `/quota` lines, the "included in plan" labels and the footer warning all disappear. The pay-as-you-go group is unaffected. It comes back by itself at the next refresh (5 minutes, or `/quota`). A transient failure (timeout, 5xx, unknown error code) still keeps the last good value.
- **⎇ Git** — branch, changed files, insertions/deletions.

Amounts are **CNY by default in the Chinese UI** (`≈¥`), USD in the English UI. The USD/CNY rate is fetched live (jsDelivr `@fawazahmed0/currency-api`), refreshed every 6 hours, cached across restarts, and falls back to the last good rate and then `7.2`. Set `OC_TASKBAR_USD_CNY` to override. `/quota` always shows the original USD value and the current rate.

M Plan is a subscription: the MiniMax share of the session/today/month figures is a catalog-price equivalent, not extra spend. Totals are unchanged, and `/quota` splits MiniMax spend by provider: the plan provider (`…coding-plan`) is labeled as included in the plan, while the pay-as-you-go provider (`minimax-cn`) gets its own line labeled pay-as-you-go — real money is never described as included. The plan label only appears when the subscription endpoint actually answered.

### Notifications

Notifications are **blurred-only**: while the TUI is focused, completions only update the trail and footer. Within a 2-second window, multiple completions are merged into one message (for example, “✅ 3 subagents finished”). Subagent/root sounds come from the built-in `opencode.notifications` plugin; oc-taskbar does not duplicate them. shell/terminal completions play at most one `done` sound per wave.

Advanced: notification channels respect the plugin storage flags `notify` and `notifyRoot` (both default on).

### Footer fallback

When the sidebar is hidden, the composer footer shows only the compact essentials: `🏃1 +2✅` (running + recently finished), `🎫1` (stuck reports), and `⚠ quota 2` when two providers are low on quota. The count is one per provider — GLM's 5-hour and weekly windows together count once — and which provider is low stays in the sidebar and `/quota`. The footer never wraps to a second line.

## Configuration

| Variable | Default | Description |
|---|---|---|
| `OC_TASKBAR_LANG` | auto | `zh` or `en`; otherwise inferred from the root-session title. |
| `OC_TASKBAR_USD_CNY` | live rate | Fixed USD→CNY rate; useful offline or for testing. |
| `OC_TASKBAR_PROBE` | unset | Append diagnostic lines to this file (zero I/O when unset). |
| `OC_TASKBAR_MINIMAX_URL` | official CN endpoint | Override the MiniMax M Plan quota endpoint; https only, plain HTTP is ignored. |
| `OC_TASKBAR_MINIMAX_BALANCE_URL` | official CN endpoint | Override the MiniMax pay-as-you-go balance endpoint; https only, plain HTTP is ignored. |
| `OC_TASKBAR_PAYG_LOW` | `50,10` | Pay-as-you-go balance warning thresholds in CNY: yellow at or below the first value, red at or below the second. |
| `OC_TASKBAR_HIDE` | unset | Hide quota providers by hand, e.g. `deepseek,zhipu,minimax` (aliases: `ds`, `glm`, `zai`, `bigmodel`; `mm` hides both MiniMax channels, `mmplan` only the M Plan, `mmpayg` / `mmbalance` only the pay-as-you-go wallet). |

Credential lookup prefers the active OpenCode credential-store entry, then environment variables: DeepSeek `DEEPSEEK_API_KEY`; Zhipu `ZAI_API_KEY` / `BIGMODEL_API_KEY` / `ZHIPU_API_KEY` / `ZHIPUAI_API_KEY` / `GLM_API_KEY`; MiniMax `MINIMAX_API_KEY`. MiniMax has two channels: the **M Plan** channel only accepts a plan credential (`…coding-plan` / `…token-plan`) and otherwise falls back to `MINIMAX_API_KEY` — it never borrows a pay-as-you-go key, so it cannot read another account's subscription and hides as soon as the plan credential is gone; the **pay-as-you-go wallet** is account-wide, so the pay-as-you-go entry (e.g. `minimax-cn`) wins, then the plan entry, then `MINIMAX_API_KEY`. Keys are used in memory only and are never logged. Quota requests time out after 8 seconds and are cached for 5 minutes; a channel that fails for a transient reason keeps its last good value, while a channel that reports no active subscription or rejects the key is hidden.

Quota and balance keys are sent to exactly these hosts: `api.deepseek.com`, `open.bigmodel.cn`, `www.minimax.cn` (M Plan windows, or `OC_TASKBAR_MINIMAX_URL`) and `api.minimax.cn` (pay-as-you-go balance, or `OC_TASKBAR_MINIMAX_BALANCE_URL`). MiniMax plan requests add `Content-Type: application/json`; nothing else is sent. `account/query_balance` is not in MiniMax's public inference docs (the documented `/v1/admin/balance` needs an Admin Key that ordinary users do not have), but it is the endpoint MiniMax's own CLI uses and a normal pay-as-you-go key returns 200; if it becomes unavailable the wallet is treated as a transient failure (last good value kept), never as expired.

## How it works

- **Shells** — subscribes to raw `shell.created/exited/deleted` events, discovers locations from the default location, events and sessions, and reconciles each location with `client.shell.list({location})`. This avoids the default-bucket blind spot and survives reconnects.
- **Subagents** — polls `experimental.job.list({kind:"subagent"})` every 10 seconds; background jobs are keyed by `childSessionID + started` generations. A running generation that disappears is a completion; completed rows that persist feed the stuck-report ledger.
- **Root sessions** — uses the client's reactive `session.active` status; the current tab's root is dimmed.
- **Terminals** — uses `experimental.persistentPty.list` and `persistent-pty.added/removed` events when the capability is present.
- **Model + effort** — subscribes to raw `session.step.started` / `session.model.selected` / `session.agent.selected` events and keys them by session in a module-level map; when no event has arrived it falls back to the session's own `model` / `agent` and the model catalog's default effort (`experimental.defaultVariant`).
- **Usage** — `session.message`, `session.stats`, `session.cost/family`, `vcs.status`, model catalog, agent list and credential store. No server-side changes.

## Compatibility and limitations

- Tested in daily use on **Windows + opencode 2.3.0**. **2.4.1** was checked against the 2.3.0 source (no breaking changes for the plugin) and passed a short real-TUI check (sidebar rows, the footer line, tab switching, task completion). **2.6.4** (2026-12-22) was re-checked: the plugin APIs used here still exist and the baseline passes (esbuild, 172 unit tests, headless probe), but there is no multi-day usage record on 2.6.4 yet. opencode iterates quickly; behavior may change in later versions.
- A user-cancelled background job looks like a normal completion (the generation disappears).
- A subagent that leaves its own background shell running may be reported as idle before that shell finishes; the trail can appear early.
- The plugin cannot disable other built-in plugins through a public API; disabling the built-in Context card is a deployment step (see above).
- Notification sounds are controlled by the host's notification settings; oc-taskbar only decides the message and whether to show a bubble.

## Development

Development rules and commands live in [AGENTS.md](AGENTS.md). Verified upstream facts (`docs/facts.md`), the handoff state and acceptance checklists (`docs/handoff.md`), workflow details (`docs/workflow.md`) and the history by version and date (`docs/progress.md`, `docs/snapshots.md`) are under [docs/](docs/); data-source notes are in [docs/api-notes.md](docs/api-notes.md).

```bash
# Fast syntax/bundle check (no node_modules required; peer deps are external)
npx esbuild tui.tsx --bundle --packages=external --format=esm \
  --jsx=automatic --jsx-import-source=@opentui/solid --outfile=/tmp/oc-taskbar.mjs
```

`npm test` runs the unit tests for `statusline.ts` and `labels.ts` (`test/statusline.test.mjs` and `test/labels.test.mjs`, built on `node:test`, no dependencies). It needs Node 22.18+ so the `.ts` modules load through type stripping.

For a real TUI check, copy the directory into `<config>/plugins/oc-taskbar`, restart the TUI, then run a background shell or subagent. Set `OC_TASKBAR_PROBE` to see `store create #N`, `jobs N running=M`, `stats today`, `quota …` and `resync all (server.connected)` lines. On Windows, `pwsh -NoProfile -File scripts\probe.ps1` runs this probe for you and prints only pass/fail verdicts; run it on its own, not alongside other commands.

## License

MIT — see [LICENSE](LICENSE).
