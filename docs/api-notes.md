# 上游 API 研究笔记（2026-10-23，源码实测）

来源：`anomalyco/opencode`（原 sst/opencode）`dev` 分支，v2.1.x。本文档是实现 `tui.tsx` 的依据，防止上游重构后迷失。

> **v1.6.3 补充（2026-11-25，opencode 2.4.1 核对）**：插件依赖的 API 在 2.3.0 → 2.4.1 之间**无破坏性变更**，下方各节继续成立；增量部分（细节见 AGENTS.md 事实 20）——①子代理完成检测自 v1.5.0 起走 `client.experimental.job.list({kind:"subagent"})` 轮询（2.3.0 起报告投递后 job 行毫秒级删除，AGENTS.md 事实 17）；②2.4.1 新增事件 `experimental.job.updated`（载荷 `{info: Job.Info}`，listed 后台 job 启动 / 转后台 / 结束时发布，终态 `Job.Status` 含 `cancelled`）与 `data.job.list(sessionID)`（"Running background jobs owned by the session or any session below it"，Experimental）——**尚未接入**，接入后可替代 10s 轮询并区分「取消」与「完成」；③`Job.Kind` 增 `video`/`codemode`（开启 `full_codemode` 后的后台 Code Mode 脚本 job 因此不在本插件任务栏内，见 AGENTS.md 事实 20⑧），服务端 experimental 组新增 `job.cancel` 处理器。

> **v1.3.0 补充（2026-11-06）**：下方「数据层懒加载」坑 2 的 `data.shell.*` 路线已**废弃**——宿主按 location（`[directory, workspaceID]`）给 shell 分桶，无参 `data.shell.list()/sync()` 只覆盖 TUI 启动目录桶（AGENTS.md 事实 16）；现插件直订原始 `shell.*` 事件 + 按桶 `client.shell.list({location})` 直连对账，不再依赖 `data.shell.*`。

> **v1.0 补充（实测教训，详见 AGENTS.md 事实 10/12/13）**：
> 1. **onMount 永不触发**——OpenTUI 的 Solid 运行时对 slotted 插件组件不跑 onMount，初始化必须内联在组件体或 setup 里；
> 2. **数据层懒加载**——`data.shell.list()` / `session.status()` 背后的 store 初始为空，只靠事件增量维护；TUI 启动前已在跑的任务必须 `data.shell.sync()` + `data.session.sync(root, {children:true})` 拉全量，否则徽标恒零；
> 3. **完成检测模式**——shell 退出即从 store 移除，标签会一并消失；需先用 `createEffect(on(list,…))` 把 id→label 存入本地 Map，列表 diff 发现消失时立即补进「已完成」信号量（60s 后超时清理）；
> 4. **双徽标实例**（sidebar + footer）共享 storage key 会自动同步偏好，但副作用（通知）需模块级 Set 按 `id:完成时刻` 去重；
> 5. **Slot input 变化 = 组件销毁重建**（事实 12）——切 tab 使 sidebar Slot 的 sessionID 变化，render 重调、实例连同一切本地 state 消失；无 input 的 `prompt.footer` 不重建（曾致 sidebar 重置而 footer 保留的不对称假象）。跨挂载状态必须放模块级 `createRoot` 单例，组件只做视图；
> 6. **读取失败 ≠ 空列表**（事实 13）——`shell.list()` 等瞬时抛错若 catch 成 `[]`，与「全部退出」不可区分 → 假完成风暴（误通知 + 假残影）。所有读取 sticky last-good，失败保持旧值；`For` 按引用复用行，列表重建时用 id→对象缓存稳定引用。

## 插件形态（TUI feature-plugin）

```tsx
import { Plugin } from "@opencode/plugin/tui"

export default Plugin.define({
  id: "oc-taskbar",
  setup(context) {
    context.ui.slot({
      append: "sidebar.content", // SlotClaim：恰好一个 placement 键
      render: (props) => <Comp context={context} sessionID={props.sessionID} />,
    })
  },
})
```

- 渲染 = SolidJS + `<box>`/`<text>`（@opentui/solid 内建元素），`Show`/`For`/`createMemo` 可用
- 样板：`packages/tui/src/feature-plugins/sidebar/{mcp,context,todo}.tsx`
- 内置顺序：Context → MCP → Todo → Footer；外部插件 `append: "sidebar.content"` 排在其后
- 挂载点：`packages/tui/src/routes/session/sidebar.tsx` → `<Slot path="sidebar.content" input={{sessionID}} />`

## SlotClaim 五种 placement

`prepend`/`append` = 目标边界内首/尾；`before`/`after` = 目标外侧相邻；`replace` = 接管（原内容可经 before/after 重组）。多个插件 claim 同一 anchor 时按启用顺序共存。

## SlotMap 全表（packages/plugin/src/tui/context.ts）

| path | input |
|---|---|
| `home.footer` / `home.footer.status` | {} |
| `prompt.footer` / `.status` / `.file` | `{sessionID?, mode: "normal"\|"shell", showDetails}` |
| `session.composer.top` | `{sessionID}` |
| `session.panel` | PanelInput |
| `sidebar.content` / `sidebar.footer` | `{sessionID}` |

## Plugin.Context 要点

`options` / `location` / `app` / `renderer` / **`client`**（OpenCodeClient API 句柄）/ **`data`**（响应式数据层）/ `attention` / `theme` / `themeMode` / `markdown` / `keymap` / `storage.store|memory`（持久化/内存响应式状态）/ `ui.dialog|toast|format.path|router|panel|tabs|model|slot`

## 数据源（v0.1 任务计数）

| 任务类型 | 通道 | 说明 |
|---|---|---|
| 后台 shell | `data.shell.list(location?)` | 数据层只存在跑的 shell（`api().shell.list` + `shell.created/exited/deleted` 事件维护）；ShellInfo 含 `metadata.sessionID`、`metadata.background` |
| 子代理 | `data.session.list()` + `data.session.status(id)` | 子代理 = 子会话（`parentID` 非空）；`status(): "idle"\|"running"`；`family(id)` 取全会话族 |
| 终端 | `client.experimental.persistentPty.list({sessionID})` | 不在 data 层；事件 `persistent-pty.added/removed` 触发刷新；能力探测 `server.info().capabilities?.persistentPty !== false` |

事件订阅：`data.on(type, handler) => () => void`（typed 于 OpenCodeEvent 联合；pty 事件名需 as-cast）。

## 装载机制

- 外部插件目录：`<config>/plugins/<dir>`（`packages/tui/src/plugin/discovery.ts`）；`opencode plugin <path> -f` 安装
- 宿主运行时映射 `@opencode/plugin`（全部子路径）与 `effect` 到宿主副本（`packages/plugin/src/runtime-modules.ts`）——插件**无需**为它们装 node_modules
- JSX：`jsx: "preserve"` + `jsxImportSource: "@opentui/solid"`（Bun 转译，参照 packages/tui/tsconfig.json）
- peer 依赖（solid-js、@opentui/*、@opencode/theme）由宿主提供

## v1.0 备忘

- 完成通知：`context.attention.notify({message, sound: {name: "subagent_done"}})`
- 展开明细：`context.ui.dialog.show()` 或 `context.ui.panel.open()`
- 状态栏徽标：`prompt.footer` slot（一行紧凑版）

## 环境教训

- 直连 GitHub/raw 可能不通（封锁）；webfetch + jsDelivr（`cdn.jsdelivr.net/gh/anomalyco/opencode@dev/<path>`）+ GitHub blob API（按 sha 取 base64）三条通道可用
- PowerShell 执行策略拦截 `.ps1`：CLI 一律用 `npm.cmd` / `opencode.cmd`

## 参考链接

原 AGENTS.md「参考」节的原文（见历史提交中的旧版）。

- 插件系统：https://zread.ai/sst/opencode/12-plugin-system
- TUI 架构：https://zread.ai/sst/opencode/17-terminal-ui-tui
- CLI 命令（plugin/service/attach）：https://zread.ai/sst/opencode/3-cli-commands
