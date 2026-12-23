# 技术进度（按版本）

每个版本做了什么、为什么这样做、验收到哪一步。想知道某个决定当初为什么这么定，或某个 bug 的根因，看这里。现行规则以 AGENTS.md 和 `docs/facts.md` 为准，往期收工快照在 `docs/snapshots.md`。

进度 1–16 正文出自 2026-12-23 瘦身前 AGENTS.md 的「技术进度（v0.1 原型，四步）」一节（见历史提交中的旧版），各条按句拆成了段落，文字未改；进度 17 为 2026-12-23 新增。

原文里的指针对照：「事实 N」「已验证事实」在 `docs/facts.md`；「第 N 条」是本文件的进度 N；「接续指引」和验收清单在 `docs/handoff.md`；「开发工作流」「提交」「发布」在 `docs/workflow.md`；收工快照在 `docs/snapshots.md`；「本文件」「本文档」指当时的 AGENTS.md。

## 目录

- 进度 1｜摸 API
- 进度 2｜最小渲染
- 进度 3｜接数据
- 进度 4｜打磨
- 进度 5｜可读化
- 进度 6｜v1.2 第 4 通道「根会话忙碌」（2026-10-23 立项；2026-10-26 实现 ✅ 代码 / 验收已关闭〔2026-11-25 归档；对应 v1.2.1，属接续指引里的「前批已验收」〕）
- 进度 7｜断连自愈
- 进度 8｜v1.3.0 shell 通道跨 location（2026-11-06 实现 ✅ 代码 / 验收已关闭〔2026-11-25 随 ①–⑫；概括性关闭，部分项为暂视为通过，依据见接续指引〕）
- 进度 9｜v1.4.0 Issue #1 + 用量状态栏（2026-11-13/14 实现 ✅ 代码 / 验收已关闭〔2026-11-25 随 ①–⑫；概括性关闭，部分项为暂视为通过，依据见接续指引〕）
- 进度 10｜v1.5.0 适配 opencode 2.3.0（2026-11-14 实现 ✅ 代码 / 验收已关闭〔2026-11-25 随 ①–⑫；概括性关闭，部分项为暂视为通过，依据见接续指引〕）
- 进度 11｜v1.6.0 通知降噪 + 人民币显示（2026-11-14 实现 ✅ 代码 / 验收已关闭〔2026-11-25 随 ①–⑫；概括性关闭，部分项为暂视为通过，依据见接续指引〕）
- 进度 12｜v1.6.3 发布工程（2026-11-14 已发布 ✅ / ✅ 30s 残影 2026-11-25 用户概括确认）
- 进度 13｜v1.6.3 适配核对 opencode 2.4.1 + 单测入库（2026-11-25 实现 ✅ 代码 / 探针已验）
- 进度 14｜v1.7.0 MiniMax M Plan 显示适配（2026-12-04 实现并发布 ✅；已 robocopy 部署）
- 进度 15｜v1.8.0 配额着色 / footer 计数 / 隐藏失效订阅（2026-12-11 实现并发布 ✅；主体已 robocopy 部署）
- 进度 16｜v1.9.0 订阅/算力分组 + MiniMax 算力余额 + M Plan 到期隐藏 + 任务行实时模型/effort（2026-12-22 实现、部署并发布 ✅）
- 进度 17｜公开仓库隐私清理、历史重写与仓库重建（2026-12-23 完成 ✅）

### 进度 1｜摸 API

✅：现行插件 API、SlotClaim、Context、数据源、装载机制全部查证并固化到 `docs/api-notes.md`（含网络通道教训：webfetch+jsDelivr/blob API 可靠，PowerShell 直连 GitHub 可能不通）

### 进度 2｜最小渲染

✅：`tui.tsx` claim `sidebar.content`，setup 实测零报错；渲染链路经 `prompt.footer` 对照实验实证打通（见事实 9）

### 进度 3｜接数据

✅ 代码 / 验收已关闭〔2026-11-25 随 ①–⑫；概括性关闭，部分项为暂视为通过，依据见接续指引〕：shell（data.shell.list）、subagent（session.list+status）、terminal（persistentPty.list+事件）三通道已实现，零任务时 dim 显示；实测「开任务→计数出现、任务完成→footer 保留 (+N done)」数据链已通（2026-10-23）；切 tab 重置 bug 已修（事实 12，store 单例化），「开任务→切 tab→侧边栏计数与残影不丢」的回归判据在接续指引 ⑥（随日常使用暂视为通过）

### 进度 4｜打磨

✅ 代码 / 验收已关闭〔2026-11-25 随 ①–⑫；概括性关闭，部分项为暂视为通过，依据见接续指引〕（v1.0.1，2026-10-23 下午）：任务明细列表（点击展开）、完成保留 60s、零任务淡显、`attention.notify` 完成通知（storage 可关）、`prompt.footer` 紧凑徽标（sidebar 关闭时兜底）均已实现；v1.0.1 修复切 tab 状态重置（事实 12）+ 对抗审查加固（事实 13 等共 9 项，含 sticky last-good、data.on 防护、窄终端 subagent 兜底 hydrate、For 引用稳定）。真实 TUI 回归（含通知声音是否真响，probe 有成败记录）随日常使用暂视为通过；2.4.1 上于 2026-11-25 晚做过一轮短测，用户反馈通过（范围与未覆盖项见 `docs/snapshots.md` 的 2026-11-25 快照 ⑦）

### 进度 5｜可读化

✅ 代码 / 验收已关闭〔2026-11-25 归档；2026-10-23 用户明确验收，见本条末尾；emoji 宽度错位仍属观察点〕（v1.1.0，2026-10-23）：任务显示「emoji + 人类语言」替代原始命令碎片——shell 走启发式命令模式表（剥 powershell/cmd/sh 包装→拆 `&&`→分类：测试🧪/构建🔨/安装📦/commit💾/push-pull🔄/检索🔍/复制移动📂（带目标 basename 点缀）/网络🌐/兜底 `💻 运行 <命令>`），不调 LLM（`client.prompt.create` 会真开会话耗 token，任务栏不适用）；子代理 title 本就是自然语言，仅清理 + 关键词配 emoji；**语种自适应**：root session 标题（宿主据用户首条消息生成）做 CJK 检测选 zh/en 文案包，kana/hangul 回退 en（暂无对应包），`OC_TASKBAR_LANG=zh|en` 强制，检测 sticky last-good。

已知局限：中途换语言不跟随（标题由首条消息定）、emoji 宽度个别终端可能错位（验收点）。原始命令/完整 title 保留在 detail（点击展开）；labelCache/`stable()` 比较字段升级为 kind+icon+label，语言切换时 tracking effect 因读取 pack() 会重跑（只刷新缓存标签，不产生假完成）；对抗审查后追加修复 4 项（同日）：分类器改逐段迭代直到命中（`cd X && npm test` 不再显示「运行 cd」）、新增 📖 查看变更类（git status/log/diff/show/blame、cat/type/head/tail）、footer-only 语种修复（prompt.footer 槽也 track 其 sessionID + fallbackHydrate 用根会话标题多数投票播种 fallbackLang）、行截断按码点切（防 agent 标题含 emoji 时代理对被切半出乱码）。

已知未修：日语纯汉字误判 zh、emoji 无降级开关、纯函数无单测（均低优先级、未立项；纯函数单测后来只覆盖了 `statusline.ts`，见进度 13）；**v1.1.1**（同日晚，用户实测驱动）：①在跑行点击无反应——根因是 tracking effect 每次输出事件无条件 `labelCache.set` 新对象，For（引用 keyed）随即重建行、expanded 被重置；改为经 `stable()` 比较后再缓存（stable 提升为 hoisted function，effect 首跑即可用）。

②点击事件改 `onMouseDown`（对齐上游 todo.tsx；`onclick` 不是 OpenTUI 属性，静默无效）。

③兜底标签过滤：exe 名不像命令（`$probeLog`、`[Console]::` 等其他会话的 PowerShell 片段）时显示 `💻 后台命令`。实测教训：**热重载残留会让 TUI 显示异常（如 shell 行凭空消失），重启 TUI 即愈**——用户报 bug 前先确认是否重启过 TUI（同日二次复现：仅 AGENTS.md 变更的 robocopy 亦触发、侧边栏与 footer 全空，无头探针实证数据通道健康——**凡 robocopy 后必重启 TUI 再验收**）；宿主不包装 shell 命令原文（无头探针 `JSON.stringify(command)` 实证），「运行 Remove-Item/[Console]::」实为其他 tab 会话的真实任务（`shell.list()` location-wide 设计使然，与内置任务面板口径一致）。用户已验收：emoji/中文文案/完成打勾/通知/跨 tab 任务/在跑行点击展开 ✓

### 进度 6｜v1.2 第 4 通道「根会话忙碌」（2026-10-23 立项；2026-10-26 实现 ✅ 代码 / 验收已关闭〔2026-11-25 归档；对应 v1.2.1，属接续指引里的「前批已验收」〕）

现有三通道观测不到根会话自身在跑——前台工具/MCP 调用挂起时任务栏恒零（用户 2026-10-23 实测：主会话 zread 卡死数分钟，任务栏始终「暂无任务」）。数据源：`data.session.list()` 中 parentID 为空且 `status(id)==="running"` 的根会话，默认排除当前 tab（slot input 的 sessionID；是否改为含当前会话 dim 显示，开发时定——「能不能关机」理论上需要完整性，但当前会话有 TUI spinner 可见）。显示：💬 + 会话 title（title 本就是自然语言，复用 labelCache/stable）；busy 语义对齐上游 session-tabs.tsx（running || pending 非 synthetic，首版保守只取 running）。与 tab 栏自带 busy 指示的冗余是有意为之（tab 指示太不显眼；且根会话在服务端跑，service stop/关机会杀——正是本插件使命）。工程约束沿用事实 10/12/13（挂载 sync、store 单例、sticky last-good）。

验收：①任一**其他** tab 的主会话发起长任务（含挂起的 MCP 调用）→ 任务栏出现该会话行（当前 tab 默认排除，见上）②切 tab 计数保留 ③完成 ✓ 残影 60s ④「不重复计数」指同一工作单位只计一次——pty 终端与根会话属不同工作单位，💬 行与终端行并存不算重复。

**开发前置实验**：实测 MCP 挂起时当前 tab 的 TUI spinner 是否持续显示（v1 教训：spinner 会失效），据此定夺「当前会话 dim 显示」还是维持排除。边界：根会话 title 未生成时（新会话首任务在跑）用兜底标签（参照 v1.1 fallbackLang 兜底思路）。

**落地记录（2026-10-26）**：用户拍板含当前 tab——当前 tab 的 💬 行 **dim（muted）显示**、完成**不留残影不响通知**（否则每次问答结束都响一声，纯噪音）；其他 tab 完整待遇（残影 60s + 通知）。实现：`activeRoot` memo（activeSession 经 parentID 上溯族根）判定「当前」；dim 烘焙进 `TaskItem.dim` 并加入 `stable()` 比较字段（切 tab 换引用重建行属预期，expanded 态随 tab 重置可接受）；footer 徽标计数**排除 dim 行**（前台工作不算后台任务；running=0 且 done=0 时整行隐藏——顺带修复 dim-only 时误显「✅ 0 个刚完成」的边角）；busy 首版只取 running；title 未生成 → `rootBusy` 兜底（zh「主会话进行中」/ en「main session busy」）；`session.active` 断连自愈见事实 15，第 4 通道抗断连性天生好于 shell。前置实验（MCP 挂起时 spinner 可见性）因用户直接拍板 dim 而作废。

**对抗审查加固（同日）**：💬 通知独立开关 `storage.store("notifyRoot")`（默认开——根会话每轮问答都完成一次，比 shell 通道天然吵，可单独静音）；README 补口径（侧栏计数含 dim 行、footer 不计）

### 进度 7｜断连自愈

✅ 代码 / 验收已关闭〔2026-11-25 随 ①–⑫；概括性关闭，部分项为暂视为通过，依据见接续指引〕（v1.1.2，2026-10-26）：修复「侧栏偶发不显示在跑 shell、内置任务面板却显示」——根因=事实 15（SSE 断连丢事件 + 宿主重连不重拉 shell + 插件只 sync 一次）。对策：`server.connected` 触发全量重同步（shell / 已 hydrate 的 root families / 终端 / fallbackHydrate）+ 60s 兜底 poll（失败 sticky last-good 天然免疫）；断连幽灵行同治。验收法：重启 TUI → 开后台任务 → 断网或合盖几秒制造重连 → 重连后侧栏应自动补上该任务（probe 可见 `resync all (server.connected)` 行——**此行是主路径唯一运行时判据**，没有它=事件订阅静默失败只剩兜底）。

**对抗审查加固（同日）**：60s 轮询从仅 shell+终端扩为含已 hydrate root families（`data.session.sync(root,{children:true})`）——若 server.connected 订阅静默失败，这是 subagent 通道断连丢失的唯一兜底（roots 通道靠宿主 session.active 自愈幸免）；package.json 版本对齐 1.2.0（此前停在 1.1.1 与 README 矛盾）

### 进度 8｜v1.3.0 shell 通道跨 location（2026-11-06 实现 ✅ 代码 / 验收已关闭〔2026-11-25 随 ①–⑫；概括性关闭，部分项为暂视为通过，依据见接续指引〕）

用户报「偶发 shell 运行中但侧栏无任务」，全机制排查（M1-M9 见当日会话）后实锤根因=事实 16（插件只读默认 location 桶）。重构 shell 通道：location 注册表（`data.location.default()` 种子 + `shell.*` 事件自带 location + `session.list()` 各会话 location 三路发现；桶键 win32 小写化+去尾分隔符归一，防路径漂移分裂）+ 自有 shell 注册表（`Map<shellID, entry>` 全局按 id 去重，`shell.created/exited/deleted` 原始事件直订——顺带绕开数据层对无 location 事件的丢弃）+ 按桶对账（`client.shell.list({location})` 全 ref 直连；新桶注册即拉、60s tick 与 server.connected 全量、脏计数丢弃过期响应防事件/对账竞态、单桶失败保留旧值）；**删除对 `data.shell.list()/sync()` 的一切依赖**（单一数据路径，下游标签/残影/通知/dim/footer 零改动）。esbuild 转译通过；验收判据=接续指引 ⑥（v1.3.0 的四项回归，暂视为通过）

### 进度 9｜v1.4.0 Issue #1 + 用量状态栏（2026-11-13/14 实现 ✅ 代码 / 验收已关闭〔2026-11-25 随 ①–⑫；概括性关闭，部分项为暂视为通过，依据见接续指引〕）



### 进度 10｜v1.5.0 适配 opencode 2.3.0（2026-11-14 实现 ✅ 代码 / 验收已关闭〔2026-11-25 随 ①–⑫；概括性关闭，部分项为暂视为通过，依据见接续指引〕）

2.3.0 起子代理默认后台，报告投递后 job 行立即删除（事实 17），v1.4.0「completed 行 → 🎫」在正常路径几乎永不触发，且 `jobChildHistory` + session diff 会漏掉完成通知。改动：①`jobGenKey(job)` = 子会话 + started，`settleJob` 统一两条完成路径（running 代际消失 / completed 行），`settledGens` 跨路径去重；

②`syncJobs` 快照按代际 diff：上一轮 running、本轮同代际不存在 → 判完成，补 ✅ 残影 + 一次 `notification: always` 通知；completed 行仍写持久账本（投递卡住兜底）；

③`jobTaskItem` 统一 running 行与残影 id（childSessionID），残影 `silent: true` 防通用通知双响；

④`jobChildHistory` 改为 5 分钟时间窗 Map（直接跟进子会话不再被永久抑制）；

⑤`stale` 过滤掉当前仍在跑的 id（resume 后不双行）；

⑥内置 Context 卡关闭项从 `opencode.jsonc` 迁到 `cli.json` 并移除旧行；

⑦v1.5.1：命令 keymap 层加 `mode: "global"`（否则斜杠菜单打开时命令被 autocomplete 模式过滤，`/quota`、`/statusline`、`/completed` 全部不可见）。esbuild 通过（60.8kb，0 错误）；headless probe 实测 `commands statusline,quota,completed`（含模拟 autocomplete 模式），插件 reconcile 无 LoadError。

已知局限：用户 cancel 的后台 job 也表现为「代际消失」→ 会显示完成；子代理自身后台 shell 未结束时未做 descendants 二次探测（按上游报告语义可能提前提醒，避免误吞最终完成）。验收清单见「开发工作流 → 接续指引」。

### 进度 11｜v1.6.0 通知降噪 + 人民币显示（2026-11-14 实现 ✅ 代码 / 验收已关闭〔2026-11-25 随 ①–⑫；概括性关闭，部分项为暂视为通过，依据见接续指引〕）

用户实测 3 个子代理每个弹 3 次通知、气泡排队 5 分钟才看到——根因是 v1.5.0/v1.5.1 连续 3 次 robocopy 热重载留下 3 个 store，且 `notification: always` + `subagent_done` 与内置通知重复。改动：①`queueNotify` 合并 2 秒窗口，按 kind 汇总成一条「✅ N 个子代理完成了」；

②统一 `notification: {when:"blurred"}`（聚焦只看残影/footer）；

③子代理/根会话 `sound:false`（内置已发声），shell/terminal 每波最多一声 `done`；

④`globalThis.__ocTaskbarInstance` 代数守卫，旧实例不再 `remember/settleJob/syncJobs/queueNotify`；

⑤`statusline.ts` 新增 `currencyFor` + `formatMoney`，中文默认 CNY、`≈` 标记；

⑥`refreshFx` 拉 jsDelivr 汇率（6h TTL、5s 超时、storage `fx` 缓存、失败回退 7.2、`OC_TASKBAR_USD_CNY` 覆盖），侧栏与 `/quota` 改用 `money`/`moneyBoth`，`/quota` 加汇率行。esbuild 通过；汇率实测 6.671（2026-11-13）；验收项见接续指引。

**v1.6.1 修复**：`money` 挂在 store 顶层，`StatusCard` 却把它当 `props.tasks.status` 的字段读（`s.money`），干净启动也崩 `s.money is not a function`；改为局部 `const money = (usd) => typeof props.tasks.money === "function" ? props.tasks.money(usd) : formatMoney(usd, "USD")`，旧代际 store 回退 USD。教训：给 store 加方法后，组件里先看 `s` 到底是 store 还是某个子对象。

**v1.6.2**：`本会话` 的 `🤖` 从「累计家族子会话数」改为只统计 `data.session.status(...) === "running"` 的子代理（完成即归零；tokens/cost 仍累计）；`/statusline` 对话框改用本地 `draft` + `await setPref`，修复连续切换时 `✅/⬜` 与侧栏不一致；DeepSeek 配额 `short` 加 `DS`（`💠 DS ¥…`）。

### 进度 12｜v1.6.3 发布工程（2026-11-14 已发布 ✅ / ✅ 30s 残影 2026-11-25 用户概括确认）

①完成残影 `RETAIN_MS` 60s→30s（shell/subagent/root/terminal 统一；历史 v1.0 记录保留 60s 不改写）；

②README 改为英文默认 + `README.zh-CN.md` 完整中文版 + 语言切换；

③新增 `assets/banner.svg` / `assets/banner.zh-CN.svg`、`CHANGELOG.md`（v0.1–v1.6.3）；

④`package.json` 1.6.3 + repository/homepage/bugs/keywords（仍无 main/exports）；

⑤GitHub 仓库补 description/topics；

⑥全量 annotated tag `v0.1`–`v1.6.3` + GitHub Releases（旧版本标 Historical；v0.1–v1.0.1 的 package.json 当时为 0.0.1、v1.1.2 为 1.1.1，已在 CHANGELOG 说明）；

⑦Issue #1 评论并关闭；

⑧Social preview 上传（1280×640，`og:image` 已核对）并修复 banner 右侧状态点与「3 running」重叠；README 图片 URL 加 `?v=2` 绕过 Camo 缓存。验证：esbuild、statusline 单测、无头探针；SVG 用 sharp-cli 渲染检查；30s 残影 2026-11-25 经用户概括性反馈确认 ✓（未单独计时）。坑：SVG 右对齐文字（`text-anchor="end"`）的包围盒会与右侧状态点重叠，状态已由行文本表达，直接删点；GitHub README 图片有 Camo 缓存，改图后加 `?v=N`。

### 进度 13｜v1.6.3 适配核对 opencode 2.4.1 + 单测入库（2026-11-25 实现 ✅ 代码 / 探针已验）

①环境已由 2.3.0 升到 2.4.1（2026-11-24 晚），开工基线在 2.4.1 上重跑全绿；

②按 tag 对比上游源码树（方法见事实 20⑦）：插件依赖的模块**无破坏性变更**，纯增量（新增 `experimental.job.updated` 事件、`job.cancel`、`data.job.list`），**插件代码零改动**；

③核实两条旧观察点：💬 行跨 location（会话不分桶，包含）、cancel 的 job（可借新事件的终态区分，未接入）；对抗审查另指出一处覆盖缺口：后台 Code Mode 脚本 job 不进任务栏（事实 20⑧）；

④新增 `test/statusline.test.mjs`（`node:test`，65 项、7 个 suite、零依赖：格式化 / context / stats / git / mergeQuota / ageText，外加 `readProviderKeys` 与 `fetchQuota` 的凭据选择和两家余额解析，`fetch` 与环境变量均注入隔离）+ `package.json` 的 `scripts.test`（仍无 main/exports）——**只覆盖 `statusline.ts`**，`tui.tsx` 内的 `detectLang` / `classifyShell` / `describeShell` / `describeAgent` 等纯函数仍无单测；

⑤验收 ⑪ 由用户确认关闭（2026-11-25 概括性确认、未单独计时，按时间线主要在 opencode 2.3.0 上）；2.4.1 上于 2026-11-25 晚由用户做过一轮短测并反馈通过（无头探针不挂载侧栏，所以由真实终端补验；范围与未覆盖项见 `docs/snapshots.md` 的 2026-11-25 快照 ⑦）。CHANGELOG 记在 Unreleased（无行为变更，不发版）。

### 进度 14｜v1.7.0 MiniMax M Plan 显示适配（2026-12-04 实现并发布 ✅；已 robocopy 部署）

①`statusline.ts`：`ProviderKeys.minimax`（`pickPlan`：先过滤「能取出 key 的条目」再排序，套餐条目 `coding-plan|token-plan` > active > 唯一；`value.type === "key"` 不放宽；DeepSeek/智谱的 `pick` 优先级零改动并有回归用例）、env 回退仅 `MINIMAX_API_KEY`、`minimaxUrl()`（默认官方 CN 端点，`OC_TASKBAR_MINIMAX_URL` 覆盖且强制 https）、`minimaxLines()`（`base_resp.status_code` 容忍缺失与字符串 `"0"`；`model_name` 白名单只有 `general`，**无「首条」兜底**；百分比须落在 0–100（剩余值在 −1…101 内即 clamp，容忍浮点漂移，越界才丢弃），计数回退要求 `total > 0` 且**语义未验证**（第三方称 `usage_count` 实为剩余量），`no general model_remains` 报错列出实际出现的 model_name；时间按毫秒优先、秒级回落并带合理性窗口，判不出时显示「重置 —」）、`usedMinimaxFive()`（侧栏与 `/quota` 共用的「5h 已用才列」判据，按显示值取整 `Math.round(percent) > 0`）、`QuotaState.minimaxFive/minimaxWeek`（5h 行 `low` 恒为 false，告警只由周窗口驱动）、`fetchQuota` 第三个任务（单跳 8s，与现有 provider 一致）、`mergeQuota` 纳入新字段。

②`tui.tsx`：侧栏配额块改为三个独立 `<Show>`（DS / GLM 5h+周 / MM），GLM 周行不再嵌在 5h 条件里（既有缺陷一并修）；MM 侧栏 `🚀 MM 周 N%`，5h 只在**取整后已用 > 0** 时追加——**`/quota` 用同一口径**（共用 `usedMinimaxFive()`；2026-12-04 用户追加决定：界面最干净，代价是看不到「窗口存在但没用过」）；`/quota` 打印周（及用过的 5h）的已用/剩余/重置、今日分摊加 `MiniMax …（订阅内）`、本月行加「含 M Plan 订阅内 …」、附 M Plan 说明行——**「订阅内」标注与说明行以套餐接口确实应答为前提**（`q.minimaxFive || q.minimaxWeek`），按量 Key 不标；footer 收集**全部** low：DS / GLM 5h `⚡N%` / GLM 周 `⚡周N%` / MM 周 `🚀N%`（对抗审查指出首版漏了 GLM 周）；`/statusline` 配额项描述与 `noQuota` 文案补 MiniMax；探针行加 `mm=ok|-` 与 `mmHost=`。

③顺带修 `zhipuPercent`（缺失/非数值不再显示 0%，改抛 `zhipu: percent missing`，与 `no CREDIT_LIMIT` 区分；数字字符串可解析、`0` 仍显示 0%）——单独提交。

④单测 95 项（v1.6.3 为 65 项：zhipu +3、MiniMax +21、审查修复 +6；含 3 处整对象断言与 `ENV_NAMES` 同步），esbuild 74.1 kb / 0 错误。

⑤文档：两份 README（凭证查找、密钥发往的三个域名、`OC_TASKBAR_MINIMAX_URL`）、CHANGELOG `[1.7.0]`、`package.json` 1.7.0。

⑥已发布：2026-12-04 经用户确认后推送 `main`、打 annotated tag `v1.7.0`、创建 GitHub Release（现为 latest）；图标 🚀 经用户确认保留。

⑦验收：2026-12-04 用户重启 TUI 后复核三条（侧栏配额三块、`/quota` 各行、footer 周百分比）通过——概括性反馈；未目测路径见收工快照 ⑤。

### 进度 15｜v1.8.0 配额着色 / footer 计数 / 隐藏失效订阅（2026-12-11 实现并发布 ✅；主体已 robocopy 部署）

由用户 2026-12-11 三条反馈驱动。

①**GLM 周额度快到上限不变色**：根因是侧栏 GLM 行是单个 `<span>`、颜色取 `zhipuFive?.percent ?? zhipuWeek?.percent`，两个窗口都在时只看 5h；改为每个窗口独立着色，共用 `quotaLevel`（0 正常 / 1 警告 / 2 危险），阈值按**界面显示的取整值**判定（对抗审查指出首版着色按原始百分比、显示按取整，94.5% 显示「95%」却是黄色）；MM 5h 维持永不变色。

②**footer 两个预警时换行**：根因是插件 `<text>` 没有 `wrapMode="none"`（上游内置 footer 每个 `<text>` 都带），且逐个窗口拼接徽标；按用户决定改为**只显示个数** `⚠ 配额 N` / `⚠ quota N`（按 provider 计，GLM 两窗口算 1 个）+ `wrapMode="none"`。

③**订阅过期/退订后仍显示**：根因是 sticky last-good 把失效当成瞬时失败（见事实 23）；新增 provider 状态机与白名单，`/quota` 对隐藏的 provider 完全静默、DeepSeek 仅 Key 被拒才隐藏（均为用户决定），`OC_TASKBAR_HIDE=deepseek,zhipu,minimax`（别名 `ds`/`glm`/`zai`/`bigmodel`/`mm`）手动隐藏。

④**验证**：单测 124 项（v1.7.0 为 95 项）、esbuild 77.7 kb / 0 错误、无头探针全绿；对抗审查两轮（首轮 10 项：修 6、保留 4 并说明理由；二轮只审修复部分，通过，另修两处 P2）。

⑤**验收**：2026-12-11 用户概括反馈目测正常；未目测路径见收工快照 ⑤。

### 进度 16｜v1.9.0 订阅/算力分组 + MiniMax 算力余额 + M Plan 到期隐藏 + 任务行实时模型/effort（2026-12-22 实现、部署并发布 ✅）

用户三条需求——①GLM/DeepSeek/MiniMax M Plan/MiniMax 算力四者并存时正确显示订阅周额度与算力余额用量（算力参照 DeepSeek 现行规则）；

②M Plan 未来到期后相关显示自动消失；

③侧栏实时显示主会话与子代理所用模型 + effort（原来要等结束/进子代理标签页）。落地：侧栏用量卡改为「订阅」（GLM 5h/周、MM 周[+已用 5h]）与「算力」（DS、MM 余额）两组标题（订阅/算力标题均为正文白色 `text.base`）、每厂商一行、三处暗灰 `─` 细线分隔（顶部指标/订阅、算力末行/Git、Git/后台任务；订阅/算力不分隔）；`/quota` 分组 + MiniMax 花费拆「订阅内 / 算力」+ 模型行；`statusline.ts` 新增双通道取 Key（`minimax` plan-only / `minimaxPayg`）、`minimaxBalanceLine`/`minimaxBalanceUrl`、`paygThresholds`/`paygLevel`、`QuotaLine.severity`、`minimaxLines` 到期规则、`minimaxCostSplit`、`shortModel`/`modelTag`/`modelLine`/`modelFull`、`hiddenProviders` 新别名；`tui.tsx` 新增 `sessionModels` 事件映射 + `modelInfoFor/modelTagFor/modelLineFor/modelFullFor`、`TaskItem.model/full`、`TaskRow` 两行式（标题 + 不缩进灰色模型行，`wrapMode="none" truncate`）、`Divider` 细线、`StatusCard` 双组与 `🔮 模型` 行、`showQuota` 分组/拆分/模型行、探针 `mmPayg=`；单测 124 → 172 项；esbuild 95.2 kb / 0 错误；无头探针 `model events subscribed`、`quota ds=ok glm=ok mm=ok mmPayg=ok mmHost=www.minimax.cn errors=-`、`commands statusline,quota,completed`、无 LoadError、探针进程 0 残留。对抗审查（reviewer 因 M Plan 2056 供给失败 → 按量 `reviewer-api` 完成，台账 9/9）：修 P1×2（今日「订阅内」补 `mmPlan` 守卫、模型事件通道加探针判据）+ 10 项 P2（钱包失效码去 2062、阈值乱序回落、`wrapMode="none"`、`model` 偏好、ref 按值比较、agent 按 id/name 匹配、gone 原因入 errors、单测补 USD/截断/乱序/多套餐凭据），保留 3 项（无 `general` 仍判 gone 但留痕；展开态随模型切换重置接受；原主题色问题在随后的界面修订中改掉）。已推送 `origin/main`（代码两提交 + 收工文档提交 + 发版文档提交），已创建 annotated tag `v1.9.0` 与 GitHub Release（latest），robocopy 部署（与 HEAD 逐字节一致）。验收与观察点见接续指引。

### 进度 17｜公开仓库隐私清理、历史重写与仓库重建（2026-12-23 完成 ✅）

用户要求复核公开仓库的隐私暴露并完整处理，分三层完成：

①**当前树脱敏**：清理 docs 与 README 中的会话标识和标题、机器网络/临时目录细节、私有仓引用、本机绝对路径、真实余额/花费/用量数据与用户对话摘录；测试夹具及 banner / social preview 中的示例数字改为虚构值；新增 `.githooks/pre-commit`，拦截非 noreply 邮箱与敏感模式；`AGENTS.md` 和 `docs/workflow.md` 同步公开仓库隐私红线与提交规则。

②**历史重写**：清理全部 68 个可达 commit 与 20 个 annotated tag 中的旧邮箱、会话敏感内容、路径/金额与内部笔记，所有作者、提交者、tagger 统一为 GitHub noreply 地址；重写后用同一棵树复跑基线三件套全绿：esbuild 95,249 字节 / 0 错误、`npm test` 459 项全过、无头探针 `PROBE PASS`。

③**远端清除**：GitHub 上重写前的不可达旧对象仍可能按旧 SHA 访问（见 `docs/workflow.md`「历史重写注意」），因此删除并重建同名公开仓库，恢复仓库描述、topics、MIT、20 个 Releases 与 issue #1（重建评论时同步移除旧 SHA）；用户手动重新上传 social preview，`og:image` 已核对为新图。新仓库与本地均为 68 commits / 20 tags，旧 SHA 与旧 issue comment ID 均返回 404，Events API 无旧 SHA，从 GitHub 新克隆全历史扫描 0 敏感命中；远程无 CI；本地部署副本已 robocopy 同步。

**注意事项**：历史重写改变全部 commit/tag hash，其他已有克隆需 `git fetch origin && git reset --hard origin/main`，新克隆正常 clone 后按 `AGENTS.md` 设置 noreply 邮箱并启用仓库 hooks（全局 Git 配置仍可能有个人邮箱）。旧个人邮箱曾在旧对象中公开过，无法追回；全仓未发现密钥、令牌或手机号，无需轮换凭据。本次无代码行为改动，既有待用户重启 TUI 目测事项不变。

接续：先读 `docs/handoff.md`「当前状态」、本进度 17 与 `docs/workflow.md`「隐私自检」「历史重写注意」；遗留只有待用户重启 TUI 目测和接续指引里的候选增强，无代码遗留。
