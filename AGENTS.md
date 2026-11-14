# AGENTS.md — oc-taskbar 开发启动文档

本文件供 opencode 会话读取，是本项目的**单一事实源**：使命、已验证事实、技术路径、约束全在此。接手即读即开工，无需再问背景。

## 项目使命

为 opencode V2 的 TUI 开发**任务监视插件**：把当前在跑的 **subagent / 后台 shell / terminal** 数量与状态**常驻**显示在侧边栏（或状态栏徽标），替代「按 ↓ 展开三栏」的手动观测。解决「会话看起来结束了但后台还有任务在跑，不知道能不能关机」的判断难题（V1 底部 spinner 在 V2 后台任务化后失效）。

[历史内容已脱敏]

以下均为查证过的结论，可直接作为设计依据，不要重新猜：

1. **仓库已迁移**：`sst/opencode` → `anomalyco/opencode`（默认分支 `dev`）。老文档里的路径以新仓库为准
2. **TUI 架构**：SolidJS + `@opentui` GPU 加速渲染，代码在 monorepo 的 `packages/tui`
3. **插件 API 现行形态**（旧 slots.tsx/runtime.tsx 已被重构掉）：`import { Plugin } from "@opencode/plugin/tui"`，`Plugin.define({ id, setup(context) })`；setup 里 `context.ui.slot({ append: "<path>", render: (props) => <C/> })`。参考样板 `packages/tui/src/feature-plugins/sidebar/mcp.tsx`
4. **插件入口规则**（实测 2.1.x；**v2.2.0 起语义大变，2026-10-28 实锤并修复**）：TUI 入口 = 插件目录下的 `tui.ts(x)` 文件；JSX 需 `jsx: "preserve"` + `jsxImportSource: "@opentui/solid"`（宿主 Bun 现场转译）。**v2.2.0 起 package.json 参与入口判定**（`packages/plugin/src/host.ts` 的 `Host.resolve`）：本地目录 manifest 同时含 `name`+`exports` → 按 npm 包模式经 exports 解析各部件，server 入口尝试顺序 `["server", ""]`——**根导出 `.` 是 server 的兜底**；无 name+exports → 按目录根部约定文件名（`server`/`index`、`tui`、`rpc`、`gui-experimental.cjs/.js`）。本插件曾带 `"exports": { ".": "./tui.tsx" }` → 2.2.0 服务端把根导出当 server 入口 import tui.tsx → 服务端进程无 solid JSX 运行时，Bun 默认转译 import `react` → `Cannot find package 'react'`（err_599bedae，面板 Runtime: server / failed）。**修复（v1.2.1）：删 main+exports 回落约定文件名模式**；上游设计：TUI-only 目录在服务端 = `Plugin entrypoint not found` LoadError（module.test.ts 断言的预期行为），TUI 侧 discovery（`tui/src/plugin/discovery.ts`）自扫 `<config>/plugins/*` 装载 tui 部件。tui.tsx 零改动；对 2.1.x 双向兼容（源码推断、未实测；旧装载器只认文件，manifest 不参与）
5. **装载机制**（实测，v2.1.x）：插件目录 = `<config>/plugins/*` 与 `<项目>/.opencode/plugins/*` 的子目录；CLI `opencode plugin add` 只收 npm/git 规格（`file:` 被拒），本地开发 = 直接把项目副本放进 plugins 目录（Windows 无符号链接权限时用 robocopy）；目录变更触发热重载（watch + reconcile）
6. **peer 依赖由宿主提供**：solid-js、@opentui/*、@opencode/theme、`@opencode/plugin` 全部映射到宿主副本，插件目录**不需要 node_modules**
7. **数据源现成**：`context.data.shell.list()`（只含在跑 shell，事件驱动维护）；子代理 = `data.session.list()` 里 parentID 非空且 `status(id)==="running"` 的会话；持久终端 = `context.client.experimental.persistentPty.list({sessionID})` + `persistent-pty.added/removed` 事件（需 `server.info().capabilities?.persistentPty !== false` 探测）——不需要新造数据层
8. **侧边栏挂载点**：`routes/session/sidebar.tsx` 里 `<Slot path="sidebar.content" input={{sessionID}}>`；内置顺序 Context→MCP→Todo→Footer，外部插件 append 在后
9. **渲染事实**（实测）：claim→resolve→render 全链路对自定义插件生效（prompt.footer 实证 render 被调用）；但**窄终端/无 tty 时 OpenTUI 不挂载 sidebar**，sidebar.content 的 claim 被 suppress——无头探针验证渲染必须换必挂载槽位或用真实终端
10. **OpenTUI 生命周期陷阱**（实测，v1.0 头号 bug 源）：**onMount 对 slotted 插件组件永不触发**——初始化代码必须放组件体/setup 内联；且数据层 store 懒加载（shell/session 列表初始为空，事件只在 sync 后进来）——**挂载时必须 `data.shell.sync()` + `data.session.sync(root,{children:true})`，否则徽标恒零**
11. **架构分权**：TUI 只是客户端（`opencode attach <url>` 可重连运行中的服务器）；后台任务挂在服务进程下，关 TUI 不死——本插件观测的就是服务端状态
12. **Slot 组件随 input 变化整体重建**（2026-10-23 实测，v1.0 头号 bug）：切换 tab → sidebar Slot 的 input（sessionID）变化 → render 重新调用 → **组件实例被销毁重建**，实例内一切本地 state（signal、缓存、onCleanup 挂的事件订阅）随之丢失；而 prompt.footer 的 Slot 无 input，切 tab 不重建——曾致「sidebar 切 tab 后重置为 none、footer 却保留 (+N done)」。对策：任务跟踪全部放模块级 `createRoot` 单例 store（setup 时创建），组件退化为纯视图。已知开发期干扰：热重载重载模块会建第二个 store，旧 root 不 dispose——重启 TUI 前可能 probe 双行/通知双响
13. **数据读取必须 sticky last-good**（对抗审查发现）：`data.shell.list()`/`session.list()` 瞬时抛错若 catch 成 `[]`，与「任务全部退出」不可区分 → 假完成风暴（误响通知+假残影 60s）。所有读取失败一律返回上次好值；`persistentPty.list` 失败保持旧列表不清空（误报完成比漏报危险——「能不能关机」判断场景）
14. **内置 Todo 侧边栏与插件不冲突、语义互补**（2026-10-23 调研）：v2 有 `packages/tui/src/feature-plugins/sidebar/todo.tsx`，显示会话中**最近一次完成的 `todowrite` 工具调用**内容（`util/todo.ts` 的 `sessionTodos` findLast 解析，四态 `[ ] [•] [✓] [-]`，>2 项可 `onMouseDown` 折叠）。更新完全依赖模型自觉调工具——「执行中忘记勾完成」的 v1 痛点 v2 依旧。与 oc-taskbar：数据源不同（message 流 vs shell/session/pty 客观状态）、挂载不冲突（内置在 Slot 内部上方、插件 append 下方）、语义互补（todo=计划/主观可过期，taskbar=执行/客观实时）——插件恰好是 todo 不可信的解药
[历史内容已脱敏]
16. **shell 按 location 分桶，无参读取只见默认桶**（2026-11-06 源码实锤 v2.2.5，回溯 v2.1.0 即如此——非 2.2.x 回归，插件一直存在的盲区）：客户端数据层把 shell 存进 `store.location[locationKey([directory, workspaceID])].shell` 分桶，`shell.created/exited/deleted` 事件写入**事件自带 location** 的桶，而 `data.shell.list()` 无参只读 `defaultLocation()`（TUI 启动目录、无 workspaceID）那个桶——其他项目目录 / worktree / workspaceID location 的 shell 对插件**永久不可见且永不自愈**（`data.shell.sync()` 无参同样只刷默认桶；之前「跨 tab 任务 ✓」能过是因为当时所有 tab 同目录同桶）。服务端同构：`core/src/shell.ts` 的 `makeLocationNode` 按 location 实例化、`list({location})` 只返回本实例在跑命令；`server/src/event-feed.ts` SSE 广播**不按 location 过滤**（全 location 事件都到客户端，插件侧可订）。两个伴生坑：①数据层对无 location 的 shell 事件直接丢弃（handleEvent `if (!event.location) return`）②locationKey 是裸字符串比较，Windows 大小写/尾分隔符漂移会把同项目分裂成两个桶。对策（v1.3.0，进度 8）：插件自管 shell 通道——`data.on` 直订原始事件（payload：created=`{info}`、exited/deleted=`{id}`，envelope 顶层带 `location`）+ location 注册表（默认位置/事件/会话列表三路播种，键做 win32 归一化）+ 按桶 `client.shell.list({location})` 直连对账（60s tick + server.connected，脏计数防事件/对账竞态，单桶失败 sticky 保留）

17. **opencode 2.3.0 子代理默认后台 + job 行毫秒级删除**（2026-11-14 源码实锤，tag v2.3.0，`packages/core/src/job.ts`、`job/list.ts`、`session/subagent-job.ts`）：子代理一律 `jobs.start({id: childSessionID, background: true, notificationID, run: execution.resume(child)})`；子会话空闲 → 结算事务写 outbox 行 → 向父会话投递 `<subagent …>` synthetic steer → `wake(parent)` → `completeBackground(notificationID)` **立即 `DELETE FROM JobTable`**。`JobList.read` 返回全部 JobTable 行 + 未被消费的后台 live 项；前台等待的 job 没有 notificationID / 行且 `!isBackgrounded` 被过滤——所以 `experimental.job.list({kind:"subagent"})` 只含后台子代理，正常完成行存活毫秒级，**completed-but-unconsumed 行只剩「投递卡住」语义**。同一 childSessionID 可同时有旧 completed 行 + 新 running 代际，快照必须按「代际 = childSessionID + started」索引，不能按 id。v1.4.0 的 `🎫 未确认` 因此收窄；正常完成改由「running 代际消失」检测（v1.5.0，进度 10）。伴生事实：TUI 内置插件开关在 `~/.config/opencode/cli.json` 的 `plugins`（`-<id>` 禁用），`opencode.jsonc` 的 `plugins` 只管服务端插件——v1.4.0 放错文件导致 Context 卡一直存在，v1.5.0 已迁移。

## 技术进度（v0.1 原型，四步）

[历史内容已脱敏]
2. **最小渲染** ✅：`tui.tsx` claim `sidebar.content`，setup 实测零报错；渲染链路经 `prompt.footer` 对照实验实证打通（见事实 9）
3. **接数据** ✅ 代码 / ⏳ 验收：shell（data.shell.list）、subagent（session.list+status）、terminal（persistentPty.list+事件）三通道已实现，零任务时 dim 显示；实测「开任务→计数出现、任务完成→footer 保留 (+N done)」数据链已通（2026-10-23）；切 tab 重置 bug 已修（事实 12，store 单例化），待用户回归验收「开任务→切 tab→侧边栏计数与残影不丢」
4. **打磨** ✅ 代码 / ⏳ 验收（v1.0.1，2026-10-23 下午）：任务明细列表（点击展开）、完成保留 60s、零任务淡显、`attention.notify` 完成通知（storage 可关）、`prompt.footer` 紧凑徽标（sidebar 关闭时兜底）均已实现；v1.0.1 修复切 tab 状态重置（事实 12）+ 对抗审查加固（事实 13 等共 9 项，含 sticky last-good、data.on 防护、窄终端 subagent 兜底 hydrate、For 引用稳定）。待用户真实 TUI 回归验收（含通知声音是否真响，probe 有成败记录）
[历史内容已脱敏]
6. **v1.2 第 4 通道「根会话忙碌」（2026-10-23 立项；2026-10-26 实现 ✅ 代码 / ⏳ 验收）**：现有三通道观测不到根会话自身在跑——前台工具/MCP 调用挂起时任务栏恒零（用户 2026-10-23 实测：主会话 zread 卡死数分钟，任务栏始终「暂无任务」）。数据源：`data.session.list()` 中 parentID 为空且 `status(id)==="running"` 的根会话，默认排除当前 tab（slot input 的 sessionID；是否改为含当前会话 dim 显示，开发时定——「能不能关机」理论上需要完整性，但当前会话有 TUI spinner 可见）。显示：💬 + 会话 title（title 本就是自然语言，复用 labelCache/stable）；busy 语义对齐上游 session-tabs.tsx（running || pending 非 synthetic，首版保守只取 running）。与 tab 栏自带 busy 指示的冗余是有意为之（tab 指示太不显眼；且根会话在服务端跑，service stop/关机会杀——正是本插件使命）。工程约束沿用事实 10/12/13（挂载 sync、store 单例、sticky last-good）。验收：①任一**其他** tab 的主会话发起长任务（含挂起的 MCP 调用）→ 任务栏出现该会话行（当前 tab 默认排除，见上）②切 tab 计数保留 ③完成 ✓ 残影 60s ④「不重复计数」指同一工作单位只计一次——pty 终端与根会话属不同工作单位，💬 行与终端行并存不算重复。**开发前置实验**：实测 MCP 挂起时当前 tab 的 TUI spinner 是否持续显示（v1 教训：spinner 会失效），据此定夺「当前会话 dim 显示」还是维持排除。边界：根会话 title 未生成时（新会话首任务在跑）用兜底标签（参照 v1.1 fallbackLang 兜底思路）。**落地记录（2026-10-26）**：用户拍板含当前 tab——当前 tab 的 💬 行 **dim（muted）显示**、完成**不留残影不响通知**（否则每次问答结束都响一声，纯噪音）；其他 tab 完整待遇（残影 60s + 通知）。实现：`activeRoot` memo（activeSession 经 parentID 上溯族根）判定「当前」；dim 烘焙进 `TaskItem.dim` 并加入 `stable()` 比较字段（切 tab 换引用重建行属预期，expanded 态随 tab 重置可接受）；footer 徽标计数**排除 dim 行**（前台工作不算后台任务；running=0 且 done=0 时整行隐藏——顺带修复 dim-only 时误显「✅ 0 个刚完成」的边角）；busy 首版只取 running；title 未生成 → `rootBusy` 兜底（zh「主会话进行中」/ en「main session busy」）；`session.active` 断连自愈见事实 15，第 4 通道抗断连性天生好于 shell。前置实验（MCP 挂起时 spinner 可见性）因用户直接拍板 dim 而作废。**对抗审查加固（同日）**：💬 通知独立开关 `storage.store("notifyRoot")`（默认开——根会话每轮问答都完成一次，比 shell 通道天然吵，可单独静音）；README 补口径（侧栏计数含 dim 行、footer 不计）
7. **断连自愈** ✅ 代码 / ⏳ 验收（v1.1.2，2026-10-26）：修复「侧栏偶发不显示在跑 shell、内置任务面板却显示」——根因=事实 15（SSE 断连丢事件 + 宿主重连不重拉 shell + 插件只 sync 一次）。对策：`server.connected` 触发全量重同步（shell / 已 hydrate 的 root families / 终端 / fallbackHydrate）+ 60s 兜底 poll（失败 sticky last-good 天然免疫）；断连幽灵行同治。验收法：重启 TUI → 开后台任务 → 断网或合盖几秒制造重连 → 重连后侧栏应自动补上该任务（probe 可见 `resync all (server.connected)` 行——**此行是主路径唯一运行时判据**，没有它=事件订阅静默失败只剩兜底）。**对抗审查加固（同日）**：60s 轮询从仅 shell+终端扩为含已 hydrate root families（`data.session.sync(root,{children:true})`）——若 server.connected 订阅静默失败，这是 subagent 通道断连丢失的唯一兜底（roots 通道靠宿主 session.active 自愈幸免）；package.json 版本对齐 1.2.0（此前停在 1.1.1 与 README 矛盾）
8. **v1.3.0 shell 通道跨 location（2026-11-06 实现 ✅ 代码 / ⏳ 验收）**：用户报「偶发 shell 运行中但侧栏无任务」，全机制排查（M1-M9 见当日会话）后实锤根因=事实 16（插件只读默认 location 桶）。重构 shell 通道：location 注册表（`data.location.default()` 种子 + `shell.*` 事件自带 location + `session.list()` 各会话 location 三路发现；桶键 win32 小写化+去尾分隔符归一，防路径漂移分裂）+ 自有 shell 注册表（`Map<shellID, entry>` 全局按 id 去重，`shell.created/exited/deleted` 原始事件直订——顺带绕开数据层对无 location 事件的丢弃）+ 按桶对账（`client.shell.list({location})` 全 ref 直连；新桶注册即拉、60s tick 与 server.connected 全量、脏计数丢弃过期响应防事件/对账竞态、单桶失败保留旧值）；**删除对 `data.shell.list()/sync()` 的一切依赖**（单一数据路径，下游标签/残影/通知/dim/footer 零改动）。esbuild 转译通过；验收判据见 README v1.3.0 条
9. **v1.4.0 Issue #1 + 用量状态栏（2026-11-13/14 实现 ✅ 代码 / ⏳ 验收）**：
   - **Issue #1 根因**：旧完成检测只对比 reactive `agents` 列表的 running→消失；后台子代理可能在进入客户端 store 前就完成（断连、快速完成、家族未 hydrate），列表 diff 从未看到它 → 无残影无通知，报告静默丢失。实验性 `client.experimental.job.list({kind:"subagent"})` 是服务端保留 completed-but-unconsumed job 的可靠通道（2.2.6 实测可用，headless probe `jobs 0`）。
   - **实现**：10s 轮询 job 通道 + `jobChildHistory` 防与 session diff 双报；完成 job 写入持久账本 `storage.store("unacked")`（最多 20 条，确认记录保留 30 天），侧栏 `🎫 未确认 (N)` 行点击跳子会话；`/completed` 管理（`m` 确认 / `o` 打开 / `a` 全部），`/completed all` 一键清空；完成瞬间 `attention.notify({notification:{when:"always"}})` 作为第二通道（仍受 `notify` 开关约束）。
   - **用量状态栏**：`statusline.ts` 纯函数（contextUsage / dailyStats / providerCost / gitStats / credential+env key 读取 / DeepSeek 余额 + 智谱 5h·周窗口解析与 sticky merge）。`tui.tsx` 内 `📊 用量` 卡（Context / 本会话 / 今日 / 配额 / Git 短行）、`prompt.footer` 极简兜底（任务数 + 未确认 + 低配额警告，不重复内置 context）、`/statusline` 偏好持久化、`/quota` 详情。数据源：`data.session.message.sync` + `data.location.model.list`、`data.session.cost/family`、`client.experimental.session.stats`、`client.vcs.status`、credential store 优先 + env 回退。
   - **验证**：esbuild 打包通过；`statusline.ts` Node 单测通过（格式化 / context / stats / git / 双 provider 配额解析 / merge）；headless probe 实测 `jobs 0`、`stats today cost=…`、`quota ds=ok glm=ok`（真实 credential + 真实端点，未打印密钥）。
   - **配置（v1.4.0 放错文件，v1.5.0 已修）**：v1.4.0 把 `"plugins": ["-opencode.sidebar.context"]` 写进 `~/.config/opencode/opencode.jsonc`（服务端配置，对 TUI 内置插件无效，2.3.0 实测 Context 卡仍显示）；v1.5.0 改到 TUI 配置 `~/.config/opencode/cli.json` 顶层（正确位置，`-<id>` 语法），并从 `opencode.jsonc` 移除旧行。插件不能用公开 API 关闭其他插件，README 已作为部署项记录。其他内置卡（MCP/Todo/SidebarFooter）保留。

10. **v1.5.0 适配 opencode 2.3.0（2026-11-14 实现 ✅ 代码 / ⏳ 验收）**：2.3.0 起子代理默认后台，报告投递后 job 行立即删除（事实 17），v1.4.0「completed 行 → 🎫」在正常路径几乎永不触发，且 `jobChildHistory` + session diff 会漏掉完成通知。改动：①`jobGenKey(job)` = 子会话 + started，`settleJob` 统一两条完成路径（running 代际消失 / completed 行），`settledGens` 跨路径去重；②`syncJobs` 快照按代际 diff：上一轮 running、本轮同代际不存在 → 判完成，补 ✅ 残影 + 一次 `notification: always` 通知；completed 行仍写持久账本（投递卡住兜底）；③`jobTaskItem` 统一 running 行与残影 id（childSessionID），残影 `silent: true` 防通用通知双响；④`jobChildHistory` 改为 5 分钟时间窗 Map（直接跟进子会话不再被永久抑制）；⑤`stale` 过滤掉当前仍在跑的 id（resume 后不双行）；⑥内置 Context 卡关闭项从 `opencode.jsonc` 迁到 `cli.json` 并移除旧行。esbuild 通过（60.1kb，0 错误）；headless probe 待部署后跑。已知局限：用户 cancel 的后台 job 也表现为「代际消失」→ 会显示完成；子代理自身后台 shell 未结束时未做 descendants 二次探测（按上游报告语义可能提前提醒，避免误吞最终完成）。验收清单见「开发工作流 → 接续指引」。

## 约束

- **公开仓库潜质**：不得写入任何密钥、账号、私人信息（本仓预期开源）
- TypeScript + TSX；风格贴近上游（Effect-TS 生态、SolidJS 组件模式）
- 原型阶段**不做 npm 发布**，本地路径装载即可；发布决策留给用户
- 上游 opencode 迭代快，API 以实测为准：本文档的事实清单若与最新源码冲突，以源码为准并回写本文件
- **部署归外部手册管**：v0.1 可用后，在 `外部手册`（外部手册库）加部署步骤并关闭其待办 9；本仓只管插件本体

## 开发工作流

- **接续指引**：新会话先读本文件 → 看「技术进度」验收状态（当前：**v1.5.0 已实现（2026-11-14），待 robocopy + 重启 TUI 验收**——实现=进度 10；v1.4.0 的「🎫 覆盖所有完成」验收口径已被 2.3.0 取代）。验收：①后台子代理完成（单独/并发 3 个/完成后父会话自动处理报告）→ 侧栏 ✅ 残影 60s + **恰好一次**通知，footer +1✅；②`🎫 未确认` 正常完成不再出现，只有投递卡住条目；`/completed` 的 m/o/a 正常、重启仍在；③内置 Context 卡消失（cli.json），用量卡 Context/会话/今日/配额/Git 正常，`/quota` 可刷新；④v1.3.0 跨 location shell 四项回归（同目录 shell、其他目录/worktree shell、重连 `resync all (server.connected)`、切 tab 计数/残影与 60s 幽灵清理）；⑤opencode 2.3.0 服务重启/handoff 后在跑 shell 仍在（上游声称跨 handoff 存活）。前批 **v1.2.1 已验收 ✓**；v1.3.0 因用户已日常使用暂视为通过。**下一开发项：无——等验收反馈**；低优先级观察点：cancel 的 job 显示为完成、子代理自带后台 shell 可能提前提醒、完成瞬间与切 tab 的 activeRoot 竞态、💬 行是否含其他项目 location 的会话未验证、日语纯汉字误判 zh、纯函数单测仅有临时 Node 脚本未入库。本仓改动提交后须重新 robocopy 才会生效；**凡 robocopy 后重启 TUI 再验收**（热重载残留，见第 5 条）。
- 环境：opencode v2.3.0（2026-11-14 核实，插件已按 2.3.0 语义适配；CLI 用 `opencode.cmd`，PowerShell 会拦截 .ps1）；插件**不需要** npm i / node_modules（peer 依赖由宿主提供）
- 装载：`robocopy <repo> "$env:USERPROFILE\.config\opencode\plugins\oc-taskbar" /MIR /XD .git`，TUI 热重载；无头探针：`Start-Process opencode.cmd --print-logs [-c]` 重定向日志 + 12s 杀进程（2026-10-23 实测 taskkill /T 只杀 cmd 壳、opencode.exe 子进程泄漏——上午探针累计泄漏 16 个僵尸进程连着服务；清杀法：`Get-WmiObject Win32_Process -Filter "name='opencode.exe'" | Where-Object CommandLine -match '--print-logs' | ForEach-Object { Stop-Process $_.ProcessId -Force }`）（注意 dump 文本是会话内容回显 + 增量渲染拆 cell，**不可 grep 验证渲染**，用 OC_TASKBAR_PROBE 或真实终端）
- 验证循环：改 tui.tsx → robocopy 同步 → 真实 TUI 看侧边栏 → 开个后台任务看计数变化
- 提交：conventional commits（`feat(slot): ...`、`docs: ...`）；远程已建（2026-10-23）：`github.com/ntexplorer/oc-taskbar`（public，MIT）——提交后 `git push`；若 push 直连失败，按外部手册的 AGENTS.md 坑位 8 处置（等待自愈或 gh api 通道）；部署归外部手册步骤 8 管辖（clone + robocopy），其他终端照该步骤即装。**坑：多行/含引号 commit 消息别用 `git commit -m "..."`**——PowerShell 里 `\"` 不是转义（是给 cmd 的），消息会被截断成 pathspec 报错（2026-10-26 实测）；且 PowerShell 5.1 的 `Set-Content -Encoding UTF8` 带 BOM 会混入提交标题。正解：here-string 写临时文件 + **无 BOM** 写盘（`[IO.File]::WriteAllText($path, $msg, (New-Object System.Text.UTF8Encoding($false)))`）+ `git commit -F $path`；已混入 BOM 时 `git commit --amend -F`（重写文件去 BOM）+ `push --force-with-lease` 修复

## 参考

- 插件系统：https://zread.ai/sst/opencode/12-plugin-system
- TUI 架构：https://zread.ai/sst/opencode/17-terminal-ui-tui
- CLI 命令（plugin/service/attach）：https://zread.ai/sst/opencode/3-cli-commands
- 外部手册：`外部手册`（本项目的立项背景记录在其 docs/PROGRESS.md 待办 9）
