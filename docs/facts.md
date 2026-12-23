# 已验证事实

上游 opencode 的实测结论，是设计依据，不要重新猜。编号固定不变，其他文档按「事实 N」引用；动相关代码前先读对应的那一条。

调查与修订：2026-10-22 调查，2026-10-23 实装载修正；来源：zread 知识库 + anomalyco/opencode 源码直读 + 实测。

以下均为查证过的结论，可直接作为设计依据，不要重新猜：

上游 opencode 迭代快，API 以实测为准：本文档的事实清单若与最新源码冲突，以源码为准并回写本文件

「事实全文」出自 2026-12-23 瘦身前的 AGENTS.md（见历史提交中的旧版），各条按句拆成了段落，文字未改。

原文里的指针对照：「事实 N」在本文件；「第 N 条」「技术进度」在 `docs/progress.md`；「接续指引」和验收清单在 `docs/handoff.md`；「开发工作流」「提交」「发布」在 `docs/workflow.md`；收工快照在 `docs/snapshots.md`；「本文件」「本文档」指当时的 AGENTS.md。

## 目录

- 事实 1｜仓库已迁移
- 事实 2｜TUI 架构
- 事实 3｜插件 API 现行形态
- 事实 4｜插件入口规则
- 事实 5｜装载机制
- 事实 6｜peer 依赖由宿主提供
- 事实 7｜数据源现成
- 事实 8｜侧边栏挂载点
- 事实 9｜渲染事实
- 事实 10｜OpenTUI 生命周期陷阱
- 事实 11｜架构分权
- 事实 12｜Slot 组件随 input 变化整体重建
- 事实 13｜数据读取必须 sticky last-good
- 事实 14｜内置 Todo 侧边栏与插件不冲突、语义互补
- 事实 15｜客户端数据层断连语义
- 事实 16｜shell 按 location 分桶，无参读取只见默认桶
- 事实 17｜opencode 2.3.0 子代理默认后台 + job 行毫秒级删除
- 事实 18｜TUI 通知语义与命中重复的三个来源
- 事实 19｜USD/CNY 显示汇率
- 事实 20｜opencode 2.4.1 核对（2026-11-25 源码实锤：tag v2.3.0 `a6b15d3` 对 v2.4.1 `6f05140`，两棵源码树按 blob SHA 求差集后只读相关 diff；全仓 5235 个 blob 变更）
- 事实 21｜MiniMax M Plan 配额接口（2026-12-04 实测，官方 CN 端点）
- 事实 22｜智谱配额 `percentage` 口径（2026-12-04 实测）
- 事实 23｜配额订阅失效信号（2026-12-11 查证，v1.8.0 落地）
- 事实 24｜v1.9.0 订阅/算力显示口径 + 实时模型/effort（2026-12-22 实测 + opencode v2.6.4 源码）

## 事实全文

### 事实 1｜仓库已迁移

`sst/opencode` → `anomalyco/opencode`（默认分支 `dev`）。老文档里的路径以新仓库为准

### 事实 2｜TUI 架构

SolidJS + `@opentui` GPU 加速渲染，代码在 monorepo 的 `packages/tui`

### 事实 3｜插件 API 现行形态

（旧 slots.tsx/runtime.tsx 已被重构掉）：`import { Plugin } from "@opencode/plugin/tui"`，`Plugin.define({ id, setup(context) })`；setup 里 `context.ui.slot({ append: "<path>", render: (props) => <C/> })`。参考样板 `packages/tui/src/feature-plugins/sidebar/mcp.tsx`

### 事实 4｜插件入口规则

（实测 2.1.x；**v2.2.0 起语义大变，2026-10-28 实锤并修复**）：TUI 入口 = 插件目录下的 `tui.ts(x)` 文件；JSX 需 `jsx: "preserve"` + `jsxImportSource: "@opentui/solid"`（宿主 Bun 现场转译）。

**v2.2.0 起 package.json 参与入口判定**（`packages/plugin/src/host.ts` 的 `Host.resolve`）：本地目录 manifest 同时含 `name`+`exports` → 按 npm 包模式经 exports 解析各部件，server 入口尝试顺序 `["server", ""]`——**根导出 `.` 是 server 的兜底**；无 name+exports → 按目录根部约定文件名（`server`/`index`、`tui`、`rpc`、`gui-experimental.cjs/.js`）。本插件曾带 `"exports": { ".": "./tui.tsx" }` → 2.2.0 服务端把根导出当 server 入口 import tui.tsx → 服务端进程无 solid JSX 运行时，Bun 默认转译 import `react` → `Cannot find package 'react'`（err_599bedae，面板 Runtime: server / failed）。

**修复（v1.2.1）：删 main+exports 回落约定文件名模式**；上游设计：TUI-only 目录在服务端 = `Plugin entrypoint not found` LoadError（module.test.ts 断言的预期行为），TUI 侧 discovery（`tui/src/plugin/discovery.ts`）自扫 `<config>/plugins/*` 装载 tui 部件。tui.tsx 零改动；对 2.1.x 双向兼容（源码推断、未实测；旧装载器只认文件，manifest 不参与）

### 事实 5｜装载机制

（实测，v2.1.x）：插件目录 = `<config>/plugins/*` 与 `<项目>/.opencode/plugins/*` 的子目录；CLI `opencode plugin add` 只收 npm/git 规格（`file:` 被拒），本地开发 = 直接把项目副本放进 plugins 目录（Windows 无符号链接权限时用 robocopy）；目录变更触发热重载（watch + reconcile）

### 事实 6｜peer 依赖由宿主提供

solid-js、@opentui/*、@opencode/theme、`@opencode/plugin` 全部映射到宿主副本，插件目录**不需要 node_modules**

### 事实 7｜数据源现成

`context.data.shell.list()`（只含在跑 shell，事件驱动维护）；子代理 = `data.session.list()` 里 parentID 非空且 `status(id)==="running"` 的会话；持久终端 = `context.client.experimental.persistentPty.list({sessionID})` + `persistent-pty.added/removed` 事件（需 `server.info().capabilities?.persistentPty !== false` 探测）——不需要新造数据层

### 事实 8｜侧边栏挂载点

`routes/session/sidebar.tsx` 里 `<Slot path="sidebar.content" input={{sessionID}}>`；内置顺序 Context→MCP→Todo→Footer，外部插件 append 在后

### 事实 9｜渲染事实

（实测）：claim→resolve→render 全链路对自定义插件生效（prompt.footer 实证 render 被调用）；但**窄终端/无 tty 时 OpenTUI 不挂载 sidebar**，sidebar.content 的 claim 被 suppress——无头探针验证渲染必须换必挂载槽位或用真实终端

### 事实 10｜OpenTUI 生命周期陷阱

（实测，v1.0 头号 bug 源）：**onMount 对 slotted 插件组件永不触发**——初始化代码必须放组件体/setup 内联；且数据层 store 懒加载（shell/session 列表初始为空，事件只在 sync 后进来）——**挂载时必须 `data.shell.sync()` + `data.session.sync(root,{children:true})`，否则徽标恒零**

### 事实 11｜架构分权

TUI 只是客户端（`opencode attach <url>` 可重连运行中的服务器）；后台任务挂在服务进程下，关 TUI 不死——本插件观测的就是服务端状态

### 事实 12｜Slot 组件随 input 变化整体重建

（2026-10-23 实测，v1.0 头号 bug）：切换 tab → sidebar Slot 的 input（sessionID）变化 → render 重新调用 → **组件实例被销毁重建**，实例内一切本地 state（signal、缓存、onCleanup 挂的事件订阅）随之丢失；而 prompt.footer 的 Slot 无 input，切 tab 不重建——曾致「sidebar 切 tab 后重置为 none、footer 却保留 (+N done)」。对策：任务跟踪全部放模块级 `createRoot` 单例 store（setup 时创建），组件退化为纯视图。已知开发期干扰：热重载重载模块会建第二个 store，旧 root 不 dispose——重启 TUI 前可能 probe 双行/通知双响

### 事实 13｜数据读取必须 sticky last-good

（对抗审查发现）：`data.shell.list()`/`session.list()` 瞬时抛错若 catch 成 `[]`，与「任务全部退出」不可区分 → 假完成风暴（误响通知+假残影 60s）。所有读取失败一律返回上次好值；`persistentPty.list` 失败保持旧列表不清空（误报完成比漏报危险——「能不能关机」判断场景）

### 事实 14｜内置 Todo 侧边栏与插件不冲突、语义互补

（2026-10-23 调研）：v2 有 `packages/tui/src/feature-plugins/sidebar/todo.tsx`，显示会话中**最近一次完成的 `todowrite` 工具调用**内容（`util/todo.ts` 的 `sessionTodos` findLast 解析，四态 `[ ] [•] [✓] [-]`，>2 项可 `onMouseDown` 折叠）。更新完全依赖模型自觉调工具——「执行中忘记勾完成」的 v1 痛点 v2 依旧。与 oc-taskbar：数据源不同（message 流 vs shell/session/pty 客观状态）、挂载不冲突（内置在 Slot 内部上方、插件 append 下方）、语义互补（todo=计划/主观可过期，taskbar=执行/客观实时）——插件恰好是 todo 不可信的解药

### 事实 15｜客户端数据层断连语义

（2026-10-26 源码实锤，`packages/client/src/solid/data.ts`）：shell 列表仅由 `shell.created/exited/deleted` 事件 + 主动 `sync()` 维护；断连时数据层把全部读缓存标记失效（等各 UI 自行重取，头注原话 "active UI owners decide what to sync again"），`server.connected` 重连处理只重拉 session.active/location/vcs/project **不含 shell**；SSE 断连间隙（网络抖动/合盖休眠）丢失的 shell 事件**永不重放** → 只在装载时 sync 一次的插件从此永远看不到这些 shell（v1.1.1「侧栏无任务/内置面板却有」偶发根因；内置任务面板走消息流、断连失效后打开会重拉，故两边分歧）。对策（v1.1.2）：插件订阅 `server.connected` 自行重同步（shell + 已 hydrate 的 root families + 终端 + fallbackHydrate），另加 60s 兜底 poll。断连间隙**退出**的 shell 同样丢事件 → 幽灵行（永显在跑），全量 shell 重同步整体替换列表、一并治愈。`session.active`（第 4 通道的 status）重连时宿主会自愈，抗断连性天生更好。SSE 重连退避 1s→30s、16ms 事件批处理

### 事实 16｜shell 按 location 分桶，无参读取只见默认桶

（2026-11-06 源码实锤 v2.2.5，回溯 v2.1.0 即如此——非 2.2.x 回归，插件一直存在的盲区）：客户端数据层把 shell 存进 `store.location[locationKey([directory, workspaceID])].shell` 分桶，`shell.created/exited/deleted` 事件写入**事件自带 location** 的桶，而 `data.shell.list()` 无参只读 `defaultLocation()`（TUI 启动目录、无 workspaceID）那个桶——其他项目目录 / worktree / workspaceID location 的 shell 对插件**永久不可见且永不自愈**（`data.shell.sync()` 无参同样只刷默认桶；之前「跨 tab 任务 ✓」能过是因为当时所有 tab 同目录同桶）。服务端同构：`core/src/shell.ts` 的 `makeLocationNode` 按 location 实例化、`list({location})` 只返回本实例在跑命令；`server/src/event-feed.ts` SSE 广播**不按 location 过滤**（全 location 事件都到客户端，插件侧可订）。两个伴生坑：①数据层对无 location 的 shell 事件直接丢弃（handleEvent `if (!event.location) return`）②locationKey 是裸字符串比较，Windows 大小写/尾分隔符漂移会把同项目分裂成两个桶。对策（v1.3.0，进度 8）：插件自管 shell 通道——`data.on` 直订原始事件（payload：created=`{info}`、exited/deleted=`{id}`，envelope 顶层带 `location`）+ location 注册表（默认位置/事件/会话列表三路播种，键做 win32 归一化）+ 按桶 `client.shell.list({location})` 直连对账（60s tick + server.connected，脏计数防事件/对账竞态，单桶失败 sticky 保留）

### 事实 17｜opencode 2.3.0 子代理默认后台 + job 行毫秒级删除

（2026-11-14 源码实锤，tag v2.3.0，`packages/core/src/job.ts`、`job/list.ts`、`session/subagent-job.ts`）：子代理一律 `jobs.start({id: childSessionID, background: true, notificationID, run: execution.resume(child)})`；子会话空闲 → 结算事务写 outbox 行 → 向父会话投递 `<subagent …>` synthetic steer → `wake(parent)` → `completeBackground(notificationID)` **立即 `DELETE FROM JobTable`**。`JobList.read` 返回全部 JobTable 行 + 未被消费的后台 live 项；前台等待的 job 没有 notificationID / 行且 `!isBackgrounded` 被过滤——所以 `experimental.job.list({kind:"subagent"})` 只含后台子代理，正常完成行存活毫秒级，**completed-but-unconsumed 行只剩「投递卡住」语义**。同一 childSessionID 可同时有旧 completed 行 + 新 running 代际，快照必须按「代际 = childSessionID + started」索引，不能按 id。v1.4.0 的 `🎫 未确认` 因此收窄；正常完成改由「running 代际消失」检测（v1.5.0，进度 10）。伴生事实：TUI 内置插件开关在 `~/.config/opencode/cli.json` 的 `plugins`（`-<id>` 禁用），`opencode.jsonc` 的 `plugins` 只管服务端插件——v1.4.0 放错文件导致 Context 卡一直存在，v1.5.0 已迁移。另一个 2.3.0 坑：`context.keymap.layer` 不写 `mode` 时默认 `base`，而斜杠自动补全打开时会 `mode.push("autocomplete")`，`useCommands({visibility:"reachable"})` 只看当前模式——插件命令会在菜单打开瞬间全部不可见（表现为输入 `/quota` 显示「No matching commands」）。插件命令层必须 `mode: "global"`（v1.5.1 修复，headless probe 在模拟 autocomplete 模式下仍能列出三条命令）。

### 事实 18｜TUI 通知语义与命中重复的三个来源

（2026-11-14 源码实锤，`packages/tui/src/attention.ts`、`feature-plugins/system/notifications.ts`）：`context.attention.notify` 的通知默认 `when:"blurred"`（可选 `always`/`blurred`/`focused`），声音默认 `when:"always"`；`sound:false` 可完全静音，`config.attention` 是全局开关。内置 `opencode.notifications`：子代理会话结束**只播 `subagent_done` 声音、不弹通知**（`notification:false`）；根会话结束 `when:"blurred"` 弹通知 + `done` 声音；父会话被报告唤醒后再结束时又播一次根会话 `done`。所以插件若再发 `notification: always` + `subagent_done` 就是第三重声音/气泡。v1.6.0 策略：插件通知统一 `when:"blurred"`、2 秒窗口合并、子代理/根会话不发声（shell/terminal 每波一声）。

**热重载**：宿主不 dispose 旧 store，旧轮询会继续通知——`globalThis.__ocTaskbarInstance` 记录代数，只有最新实例允许 `syncJobs/settleJob/remember/queueNotify`，旧实例全部 early-return（`store create #N` probe 可见代数）。

### 事实 19｜USD/CNY 显示汇率

（2026-11-14 实测）：`session.stats` 的 cost 始终是 provider 目录的 USD。显示层用 `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json` 的 `usd.cny`（带 date，国内可达）；装载时拉取、每 6 小时刷新，storage `fx` 缓存跨重启，失败回退 7.2，`OC_TASKBAR_USD_CNY` 可强制覆盖。中文界面默认 CNY（`≈¥`），英文 USD；`/quota` 同时保留 `($…)` 原值并显示汇率与更新时间。备用源：`latest.currency-api.pages.dev`、`open.er-api.com`（实测均可用，未接入，主源失败时回退缓存/常量）。

### 事实 20｜opencode 2.4.1 核对（2026-11-25 源码实锤：tag v2.3.0 `a6b15d3` 对 v2.4.1 `6f05140`，两棵源码树按 blob SHA 求差集后只读相关 diff；全仓 5235 个 blob 变更）

①**插件 API 契约不变、纯增量**——`packages/plugin/src/tui/*`（`Plugin.define`）、入口解析 `plugin/src/host.ts`、TUI 装载链 `tui/src/plugin/{discovery,watch,structure,render,api}`、`attention.ts`、内置通知 `feature-plugins/system/notifications.ts`、`routes/session/sidebar.tsx`（`sidebar.content` 槽）、`server/src/event-feed.ts`、`core/src/session/subagent-job.ts` 的 blob 全部相同；`plugin/src/tui/context.ts` 只新增 `data.job.list(sessionID): JobInfo[]`。事实 4/8/12/15/16/18 在 2.4.1 继续成立。

②**job 通道（事实 17）语义不变**：`experimental.job.list` 仍支持 `kind` 过滤，`Job.Status` 仍为 `running|completed|error|cancelled`；增量部分——新增事件 **`experimental.job.updated`**（`{info: Job.Info}`，listed 后台 job 启动 / 转后台 / 结束时由 core 发布，源码注释写明 *Experimental: may change without compatibility guarantees*）、新增 `job.cancel` 端点、`Job.Kind` 增 `video`/`codemode`、客户端数据层新增 `store.job`/`jobTree` 与 `data.job.list/sync(sessionID)`（收到非 running 的 updated 即删）。

**未接入**（现版经用户概括性确认、事件标注 Experimental）；接入后可把完成检测从 10s 轮询降到事件级，并靠终态 `status` 区分 cancelled 与 completed。

③**shell 通道（事实 16）不受影响**：`core/src/shell.ts` 重构为 CommandHost 抽象、`environment.hostsServer` 取代 `location.workspaceID === undefined`，`Shell.Event.Created` 仍带 `{location}` 发布，按 location 实例化与 `list({location})` 口径不变。

④**`data.session.list()` 不按 location 分桶**（会话存于全局 `store.session.*`；只有 vcs / usageLimits / shell / mcp / websearch / integration 走 `store.location`）——💬 根会话行天然包含其他项目 location 的会话。

⑤**内置 prompt footer 变拥挤**：改用 `busyCounts()`（新文件 `routes/session/composer/tabs.ts`，口径=当前会话的 codemode 脚本 job + 家族内 `running` 或名下有 listed job 的子代理 + `metadata.sessionID` 等于当前会话的 shell）显示 `scripts · subagents · shells`，与 `FooterBadge` 同行，窄终端下需留意截断（2026-11-25 晚用户目测：内置计数在右、徽标在左，不冲突；极窄窗口未测）。

⑥**2.4.1 基线全绿**（同日）：esbuild 0 错误（66.7 kb）、`npm test` 65 项通过、无头探针 setup / footer body / jobs / stats today / quota / commands 全部正常且 `plugin reconciliation completed plugins=15`；v1.6.3 在多日使用中符合要求（按时间线主要在 2.3.0 上，不构成 2.4.1 的回归证据）；2.4.1 上 2026-11-25 晚做过一轮真实 TUI 短测，用户反馈通过（范围与未覆盖项见 `docs/snapshots.md` 的 2026-11-25 快照 ⑦）。

⑦**方法备忘**：`gh api repos/anomalyco/opencode/commits/<tag>` 取 commit → `git/trees/<sha>?recursive=1` 取两棵树的 blob SHA 做差集 → 只对相关文件 `contents/<path>?ref=<tag>`（base64）下载后 `git diff --no-index`；TUI 日志 `~/.local/share/opencode/log/opencode.log` 按 `component=plugin` 可查 reconcile 结果（`plugins=N`）。「相关文件」应从 `tui.tsx`/`statusline.ts` 的 API 调用机械推导——本次为手选，事后按复审建议补做机械核对：①生成的客户端类型 `packages/client/src/promise/generated/types.ts` 两版对比，顶层声明 866→902，新增 65、删除 29（全为 `Schedule*`），同名而正文有变的仅 10 个且全为增量（新增可选字段 / 联合成员 / 入参放宽）——与插件相关的为 `JobInfo`（+`JobVideo | JobCodeMode`）、`ExperimentalJobListInput.kind`（+video / codemode）、`ModelType` 与 `ModelListInput.types`（+video）、`ModelInfo.experimental.speed`、`EventSubscribeInput` / `V2Event`（+`job.updated`），其余为 `ConfigEntry` / `ExperimentalFileWriteInput` / `VoiceModel`；

②处理器层按 blob SHA 比对：`handlers/session.ts`、`handlers/vcs.ts`、core 的 `vcs.ts` / `credential.ts` / `session/stats.ts` 两版相同，`handlers/credential.ts` 只改了 remove（插件只读）、`handlers/model.ts` 只去掉了等待插件。

⑧**覆盖缺口（2026-11-25 对抗审查提出，已读源码核实）**：2.4.1 新增 Code Mode 脚本 job（`core/src/codemode/job.ts`，v2.3.0 无此文件）——开启 `full_codemode` 开关后，每次脚本执行都经 `jobs.start` 成为 `kind:"codemode"` 的 job，前台最多阻塞 2 分钟（或调用自带的 `timeout`），超时或调用带 `background:true` 即转后台、工具调用先返回，会话可以空闲而脚本仍在跑；本插件只轮询 `kind:"subagent"`，这类脚本**不进任务栏**，而内置 footer 会显示 `scripts`——正对「能不能关机」场景。非回归（2.3.0 无此 job 类型）。开关解析见 `core/src/flag/resolve.ts`：优先级为 `OPENCODE_FLAGS`（`key` / `-key` / `all`）> 配置的 `experimental.<key>`（及 `experimental.all_flags`）> 默认（仅 `local` / `dev` 渠道开启，release 一律关闭）。release 渠道默认关闭；可按上文优先级通过 `OPENCODE_FLAGS` 或配置 `experimental.<key>` 开启（`codemode/job.ts` 注释称 `timeout` / `background` 入参仅 `full_codemode` 下存在）。若将来默认开启，此缺口会从边缘变成主流，升级 opencode 时须复查；可与 `job.updated` 接入一并决定是否放宽 `kind`。

### 事实 21｜MiniMax M Plan 配额接口（2026-12-04 实测，官方 CN 端点）

`GET https://www.minimax.cn/v1/token_plan/remains`，`Authorization: Bearer <订阅 Key>` + `Content-Type: application/json`；直连返回 200 且可解析。响应形状：顶层 `model_remains`（数组）+ `base_resp{status_code,status_msg}`；实测响应只有一条 `model_name="general"`（无 `video`）。条目字段：`start_time`/`end_time`/`weekly_start_time`/`weekly_end_time` 是**毫秒 epoch**（`end_time-start_time` 恰好 5h、周窗口恰好 7d）；`remains_time`/`weekly_remains_time` 是**剩余时长毫秒**（不是时间戳）；`current_interval_remaining_percent`/`current_weekly_remaining_percent` 是**剩余百分比**（已用 = 100 − 剩余）；`current_interval_total_count`/`current_interval_usage_count`/`current_weekly_total_count`/`current_weekly_usage_count` 在 M Plan 下**全为 0**（按百分比计，计数不可用）；`current_interval_status`/`current_weekly_status` 实测为 1（语义未查证，插件不使用）。M Plan 语义（platform.minimax.cn 文档）：Go/Explore/Build 档的 M4、图片、视频**只消耗周额度**，其他模型同时消耗 5h 与周；Scale 只有周窗口；窗口自首次使用起算、到期刷新；订阅 Key 不能与按量 Key 混用。opencode 侧 provider id = `minimax-cn-coding-plan`（显示名 `MiniMax Token Plan (minimax.cn)`，baseURL `https://api.minimax.cn/anthropic/v1`），凭据在 credential store 中 `type=key`。第三方报告的 `api.minimaxi.com` 同路径与旧路径 `/v1/api/openplatform/coding_plan/remains` 实测同样返回 200 且形状一致，但按既定决定**只用官方 CN 主机**（不把订阅 Key 发往第二个域名）。

**订阅制金额口径**：`session.stats` 的 MiniMax cost 是目录按量价而非真实支出——插件总额保持不变，只在 `/quota` 把 MiniMax 分摊标注「订阅内」并附一行 M Plan 说明；**标注以套餐接口确实应答为前提**（`q.minimaxFive || q.minimaxWeek`），按量 Key 的真实支出不加标注（对抗审查指出首版按「有 MiniMax 花费」标注，会把真金白银说成不扣费）。

### 事实 22｜智谱配额 `percentage` 口径（2026-12-04 实测）

`GET https://open.bigmodel.cn/api/monitor/usage/quota/limit` 的 `data.limits[]`（`type="CREDIT_LIMIT"`）字段只有 `currentValue / nextResetTime / number / percentage / remaining / type / unit / usage`，**没有 `total`**。实测 5h 条目（`unit=3,number=5`）与周条目（`unit=6,number=1`）均满足 `remaining + currentValue ≈ usage`（即 `usage` 实为额度上限、`currentValue` 为已用），`percentage` = 已用百分比（`(usage - remaining) / usage` 截断取整）。所以插件把 `percentage` 当**已用**、低配额阈值 `≥80` 是对的；首版 footer 曾漏报周窗口（见进度 14②）。

### 事实 23｜配额订阅失效信号（2026-12-11 查证，v1.8.0 落地）

三个配额接口出错时**不一定**返回 HTTP 错误码，判定必须看响应体；而 sticky last-good（事实 13）会把「订阅已过期」当成「瞬时失败」永久保留旧行——这是过期/取消订阅后仍显示旧行的根因。

**MiniMax** `GET /v1/token_plan/remains` 出错也返回 HTTP 200，看 `base_resp.status_code`：官方文档写 `1016` = API Key 无效、`1003` = Key 无权限或 GroupId 不匹配；第三方插件文档写 `2062` = 没有生效中的订阅、`1004` / `2049` = Key 被拒或区域不对（**未实测**）。

**智谱** `GET /api/monitor/usage/quota/limit` 鉴权失败同样是 HTTP 200 + body `code: 401`（社区报告）；`limits` 为空 / 无 `CREDIT_LIMIT` = 没有套餐窗口（社区 issue 里团队版也返回空）；聊天接口文档有 `1309` = 「GLM Coding Plan 套餐已到期」（HTTP 429），**配额接口是否返回同码未验证**。

**DeepSeek** 是余额制，没有「过期」概念，只有 HTTP 401/403（Key 被拒）才算失效。v1.8.0 口径：每个 provider 带 `ok | none | gone | error` 状态，只有白名单里的明确信号（HTTP 401/403；MiniMax `2062`/`1016`/`1003`/`1004`/`2049`；智谱 `401`/`1000`/`1001`/`1003`/`1005`/`1309` 或无 `CREDIT_LIMIT`）才隐藏，其余（超时、5xx、429、未知错误码、智谱 `percent missing`）一律保留上次好值；隐藏立即生效、每 5 分钟刷新自愈；`OC_TASKBAR_HIDE` 可手动隐藏。

### 事实 24｜v1.9.0 订阅/算力显示口径 + 实时模型/effort（2026-12-22 实测 + opencode v2.6.4 源码）

①**MiniMax 两条凭据**：opencode 2.6.4 的 credential 表（SQLite `~/.local/share/opencode/opencode.db`）可同时有 `minimax-cn-coding-plan`（M Plan 订阅）与 `minimax-cn`（按量算力）；实测凭据表可同时存在套餐与按量条目（以及其余 provider 的凭据）。

②**套餐接口与 Key 类型无关**：`GET https://www.minimax.cn/v1/token_plan/remains` 用按量 Key 也返回 200 + `status_code=0`，窗口与 M Plan Key 完全一致（实测窗口字段与订阅状态一致，周额度用满时 `weekly_status=2`）；插件仍让 M Plan 通道**只认套餐凭据**（`…coding-plan`/`…token-plan`）+ `MINIMAX_API_KEY`，不拿按量 Key 顶替（避免跨账号误读；删凭据即隐藏）。

③**算力余额接口**：`GET https://api.minimax.cn/account/query_balance` + `Authorization: Bearer <普通 Key>`，HTTP 200，`base_resp.status_code` + `available_amount / cash_balance / voucher_balance / credit_balance / owed_amount`（字符串金额；实测 `available_amount` 与 `cash_balance`、`voucher_balance`、`credit_balance`、`owed_amount` 满足加和关系，按量消费时金额会变化），任一 MiniMax Key（按量或套餐）返回同一账号钱包。

**不在公开推理文档里**（文档的 `GET https://api.minimax.cn/v1/admin/balance` 要 Admin Key，普通 Key 返回 403 `token_type_mismatch`），是 MiniMax 官方 CLI 在用的端点（第三方文档）。Key 被拒时**HTTP 仍 200 + `base_resp.status_code=1004`**（套餐接口 msg "login fail…"，余额接口 msg "cookie is missing…"）→ MiniMax 的拒绝判定必须看响应体 `base_resp`，`getJson` 只认 HTTP 401/403 不够。

④**钱包阈值统一**：DeepSeek 与 MiniMax 算力共用一套规则（原 DeepSeek 20 元单阈值改掉）：≤¥50 黄、≤¥10 或欠费>0 红，`OC_TASKBAR_PAYG_LOW=50,10` 覆盖；`QuotaLine.severity`（1/2）用于无百分比的余额行，`quotaLevel` 优先用它；`lowProviderCount` 把 MiniMax 钱包单列（M Plan 与钱包各算一个，最多 4）；`OC_TASKBAR_HIDE` 增 `mmplan` / `mmpayg`（别名 `mmbalance`），`minimax`/`mm` 同时隐藏两条通道。

⑤**到期自动消失判定矩阵**：套餐端点 HTTP 401/403 或 `base_resp.status_code ∈ {2062,1016,1003,1004,2049}` → gone；`model_remains` 为空或无 `general` → **改判 gone**（v1.8.0 当瞬时错误 → sticky 永久留旧行，这是「到期后还在」的根因）；窗口 `end_time`/`weekly_end_time` 早于现在 15 分钟以上（`MINIMAX_EXPIRY_GRACE_MS`）→ 该窗口隐藏，两个都过期 → gone；未知错误码/超时/5xx → 保留上次好值。真到期响应无法在有效订阅上直接复现，由单测注入覆盖。

⑥**花费拆分**：`session.stats` 按 provider id 区分 `…coding-plan`（订阅内）与 `minimax-cn`（算力），`minimaxCostSplit(stats)` 拆 `{plan, payg}`；v1.8.0 把两者合并且只要 M Plan 应答就整笔标「订阅内」——按量真金白银被说成不扣费，已改。

⑦**分组标题不用颜色也不用加粗**：两组标题 `▌ 订阅` / `▌ 算力` 均为正文白色 `text.base`——曾试过 `action.primary.*`（白/对比白）、`feedback.info`（青蓝）、`hue.interactive[200]`（杂色）、`syntax.type`（暖金），均不满意，最终全部换回白色，分组靠 `▌` 与 `─` 细线；**加粗在既有终端环境不可见**（`JetBrainsMono Nerd Font` 字重固定 Medium、无 bold 规则；`<b>` 在 OpenTUI 合法且官方侧栏在用，但该字体下无视觉差异）→ 新加行不用 `<b>`。每个厂商一行、`wrapMode="none"`、空组连标题一起隐藏。用量卡模型行图标 `🔮 模型`（原 `🤖` 与子代理混淆，`⚙️` 反馈太小）。

**模块分隔**：暗灰 `─`×20 细线（`text.muted`、`truncate`）只在三处——顶部指标（以模型行结尾）/ 订阅、算力最后一行 / Git、Git / 后台任务标题；订阅与算力之间**不分隔**；相邻模块为空时细线隐藏。

⑧**实时模型 + effort（v2.6.4 源码）**：`session.step.started` 事件 `data = {sessionID, assistantMessageID, agent, model:{providerID,id,variant?}, credentialID, …}`，step 开始即发、SSE 事件不过滤（raw `data.on` 全收）；`session.model.selected` `{sessionID, model, previous}`、`session.agent.selected` `{sessionID, agent}`；`Model.Ref.variant` 即 effort；`Model.Info.experimental.defaultVariant` 给缺省 effort；`Agent.Info.model` 给代理默认模型；解析顺序 `session.model → agent.model → lastModel → fallback`；v2.6.4 无 `message.updated` 事件；`JobInfo` 无模型字段（有 `job.agent`）。插件用模块级 Map（`sessionModels`，实例代数守卫、上限 400）记事件，回退 `data.session.get(id)` 的 `model/agent` → `data.location.agent.list(location)` 找代理默认模型 → 模型目录 `defaultVariant`；effort 未知显示 `-`；MiniMax 两个 provider 模型 id 相同（`MiniMax-M4`）→ 行尾必带渠道后缀 `·订阅` / `·算力`；任务行改两行式：第一行标题 `wrapMode="none" truncate` 按侧栏实际宽度截断（不再为后缀固定让位，修复窄侧栏把模型裁成半截），第二行不缩进灰字 `GLM-5.4 · max` / `M4 · high · 订阅` / `M4 · high · 算力`（`modelLine` 纯函数；`shortModel` 去 `MiniMax-` 前缀、`glm-`→`GLM-`、去 vendor 前缀、>14 码点截断）；`TaskItem.model` 进 `stable()`；展开行仍显示 `provider/model#variant · agent`；用量卡 `🔮 模型` 行（`/statusline` 独立开关 `model`）与 `/quota` `模型` 行显示当前会话（仍用 `modelTag` 的 `#` 格式）；模型事件通道有探针判据（`model events subscribed`、首个解析出的 `model event session=…`、失败时 `model events fail …`）；`rememberModel` 按值比较 ref（避免每 step 失效全量行）。

**钱包失效码**：`account/query_balance` 用单独集合 `{1016,1003,1004,2049}`（1004 实测；2062 是套餐语义，不得隐藏钱包）；`track` 的 gone 分支也把原因写进 `errors`（`<provider>: gone: …`）→ 探针 `errors=` 可见。

⑨**opencode 升级**：2026-12-22 核实上游已到 **2.6.4**（`--version`），此前基线为 2.4.1——本插件用到的 data/route/凭据 API 全部仍在（`session.list/get/family/cost/status/sync`、`message.list/sync`、`data.on`、`client.shell.list({location})`、`experimental.session.stats`、`experimental.job.list`、`experimental.persistentPty.list`、`vcs.status`、`credential.list`）；事实 15–20 未逐条重测，但基线三件套在 2.6.4 全绿（见进度 16）。

## 设计决定（用户拍板，要改先问）

这些口径是用户看着效果定的，原本散记在各版本进度里，这里集中列出；括号内是出处的全文位置。

1. 任务标签用「emoji + 人类语言」，不调 LLM；语种按根会话标题检测，`OC_TASKBAR_LANG=zh|en` 强制，检测 sticky last-good。（进度 5）
2. 💬 根会话行包含当前 tab：当前 tab 的行 dim 显示，完成不留残影、不响通知；footer 徽标计数排除 dim 行。💬 通知有独立开关 `notifyRoot`，默认开。（进度 6）
3. 完成残影保留 30 秒，原为 60 秒。（进度 12）
4. 通知：失焦才弹，2 秒窗口内的多个完成合并成一条；子代理和根会话不发声，shell 与终端每波最多一声。（进度 11）
5. footer 的低配额预警只显示个数 `⚠ 配额 N` / `⚠ quota N`，按 provider 计，GLM 两个窗口算 1 个。（进度 15）
6. 配额按窗口独立着色，阈值按界面显示的取整值判定。（进度 15）
7. MiniMax 的 5 小时窗口只在取整后已用大于 0 时显示，侧栏与 `/quota` 共用 `usedMinimaxFive()`。（进度 14）
8. 订阅过期等情形只有白名单里的明确信号才隐藏 provider；`/quota` 对隐藏的 provider 完全静默；DeepSeek 仅在 Key 被拒时隐藏。（进度 15、事实 23）
9. 钱包阈值：≤¥50 变黄，≤¥10 或欠费变红，`OC_TASKBAR_PAYG_LOW` 覆盖。（事实 24）
10. M Plan 通道只认套餐凭据和 `MINIMAX_API_KEY`，不拿按量 Key 顶替；「订阅内」标注以套餐接口确实应答为前提。（事实 21、24）
11. 配额查询只用官方 CN 主机，不把订阅 Key 发往第二个域名。（事实 21）
12. 中文界面金额默认 CNY 并带 `≈` 标记，英文界面为 USD；汇率来源与回退见事实 19。（进度 11）
13. 用量卡：模型行图标是 `🔮 模型`；`▌ 订阅` 与 `▌ 算力` 两个分组标题用白色 `text.base`，不加粗；暗灰细线只在三处，订阅与算力之间不加分隔。（事实 24）
14. 任务行是两行式：第一行标题按侧栏实际宽度截断，第二行用不缩进的灰字写 `模型 · effort`，MiniMax 行尾带 `·订阅` 或 `·算力`；30 秒完成残影行不显示模型行。（进度 16）
15. TUI 内置的 Context 卡在 `~/.config/opencode/cli.json` 里关闭，MCP、Todo、SidebarFooter 三张卡保留。（进度 9）

## 已知局限（截至 v1.9.0）

- 用户 cancel 的后台 job 也表现为「代际消失」，会显示成完成；接入 `experimental.job.updated` 的终态可解。（进度 10）
- 子代理自己的后台 shell 没结束时没有做 descendants 二次探测，可能提前提醒。（进度 10）
- 日语纯汉字会被判成 zh；emoji 没有降级开关。（进度 5）
- `tui.tsx` 里剩下的 store、组件和副作用逻辑没有单测，靠探针和真实 TUI 目测。语种检测、文案包、shell 分类和标签这些纯函数 2026-12-23 起搬到了 `labels.ts`，有特征测试 `test/labels.test.mjs`。任务标题的截断由宿主负责，`labels.ts` 里没有截断函数；模型名的码点截断在 `statusline.ts` 的 `shortModel`，有用例。（进度 5、13）
- 开启 `full_codemode` 后，Code Mode 脚本 job 不进任务栏。（事实 20）
- MiniMax 旧路径的计数回退语义没有验证。（事实 21）
- 配额接口失败时 `/quota` 完全静默，不易排查。
