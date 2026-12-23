# AGENTS.md — oc-taskbar

本文件只放硬规则、命令和指针，每个会话和每个子代理都带着它。细节、历史和当前状态都在 `docs/`，见文末索引。收工只更新 `docs/handoff.md` 的「当前状态」，不往本文件追加。

## 使命

为 opencode V2 的 TUI 开发**任务监视插件**：把当前在跑的 **subagent / 后台 shell / terminal** 数量与状态**常驻**显示在侧边栏（或状态栏徽标），替代「按 ↓ 展开三栏」的手动观测。解决「会话看起来结束了但后台还有任务在跑，不知道能不能关机」的判断难题（V1 底部 spinner 在 V2 后台任务化后失效）。

## 红线

违反后不会报错，只会静默回归。括号里是 `docs/facts.md` 的事实编号，动相关代码前先读那一条。

1. `package.json` 不加 `main` / `exports`。2.2.0 起服务端会把根导出当 server 入口去加载 `tui.tsx`，插件随即加载失败。（事实 4）
2. slotted 组件里 `onMount` 永不触发，初始化写在组件体或 setup 里；挂载时主动重同步 shell 与 session。（事实 10）
3. 任务跟踪放模块级 `createRoot` 单例 store，组件只做视图。Slot 的 input 一变，例如切 tab，组件就整体重建。（事实 12）
4. 数据读取失败一律返回上次好值，不许 catch 成 `[]`，那和「任务全部退出」分不开。（事实 13）
5. shell 通道只走自有注册表、原始 `shell.*` 事件和按 location 分桶的对账，不用 `data.shell.list()` 或 `sync()`，它们只看得到默认桶。（事实 16）
6. 断连后靠 `server.connected` 重同步，外加 60 秒兜底轮询。SSE 断连期间丢的事件不会重放。（事实 15）
7. 热重载不会销毁旧 store。通知、结算、重同步只允许最新代数的实例执行。（事实 18）
8. 插件通知统一 `when: "blurred"`，子代理和根会话 `sound: false`，2 秒窗口合并。内置通知已经发过一轮。（事实 18）
9. 插件命令的 keymap 层必须写 `mode: "global"`，否则斜杠菜单一打开，命令就全部消失。（事实 17）
10. job 快照按「代际 = childSessionID + started」索引，不按 job id。完成的 job 行只存活毫秒级。（事实 17）
11. 配额接口出错不一定给 HTTP 错误码。只有白名单里的明确失效信号才隐藏 provider，其余保留上次好值；MiniMax 的拒绝要看响应体的 `base_resp.status_code`。（事实 23、24）
12. 界面和口径的既定决定在 `docs/facts.md` 的「设计决定」里，要改先问用户。
13. 口径只写一份：侧栏和 `/quota` 共用的判断放 `statusline.ts` 纯函数并配单测，调用方只读函数。
14. TUI 内置插件的开关在 `~/.config/opencode/cli.json`；`opencode.jsonc` 的 `plugins` 只管服务端插件。（事实 17）
15. 探针必须单独运行。robocopy 之后先重启 TUI 再验收。用户报显示异常时，先确认是否重启过 TUI。

## 约束

- **公开仓库隐私红线**：不得写入任何密钥、令牌、账号凭据、个人邮箱、会话 ID 或标题、私有仓名、本机绝对路径、机器/网络/临时目录细节、真实余额/花费/用量数据，也不得逐字引用用户对话（本仓公开）。新克隆先执行 `git config core.hooksPath .githooks`，并把 `user.email` 设为 GitHub noreply 地址；`.githooks/commit-msg` 拦 BOM，`.githooks/pre-commit` 拦非 noreply 邮箱与敏感模式。
- TypeScript + TSX；风格贴近上游（Effect-TS 生态、SolidJS 组件模式）
- 原型阶段**不做 npm 发布**，本地路径装载即可；发布决策留给用户
- 上游 opencode 迭代快，API 以实测为准：`docs/facts.md` 若与最新源码冲突，以源码为准并回写该文件
- **部署**：本地装载/部署按 README 的安装说明执行（clone + 复制到 opencode 插件目录）；本仓只管插件本体，不复制外部手册内容

## 命令

改代码后必跑基线三件套，全绿才算改完：

1. 构建：`npx.cmd --yes esbuild tui.tsx --bundle --packages=external --format=esm --jsx=automatic --jsx-import-source=@opentui/solid --outfile=<临时文件>`，要求 0 错误。
2. 单测：`npm test`，要求全部通过。
3. 探针：`pwsh -NoProfile -File scripts\probe.ps1`，要求最后一行是 `PROBE PASS`。必须单独运行，判定项和手工配方在 `docs/workflow.md` 的「部署与无头探针」。

部署：`robocopy <repo> "$env:USERPROFILE\.config\opencode\plugins\oc-taskbar" /MIR /XD .git`，然后重启 TUI 再目测。

提交：conventional commits。新克隆先执行 `git config core.hooksPath .githooks`，并把 `user.email` 设为 GitHub noreply 地址（仓库级配置不随 clone 带走），启用提交说明 BOM 检查与提交前邮箱/隐私模式检查。多行或含引号的提交说明用 `write` 工具写临时文件再 `git commit -F`；提交或 amend 之后确认 `git status` 干净再推送。在管道里匹配原生命令的中文输出之前，先把 `[Console]::OutputEncoding` 设为 UTF-8。推送前先过对抗审查。

发布：改 `package.json` 版本和 `CHANGELOG.md`，提交，打 annotated tag，推送分支和 tag，`gh release create`。

## 索引

| 要做什么 | 读哪里 |
|---|---|
| 接着上次的活干，看当前版本和待办 | `docs/handoff.md` 的「当前状态」 |
| 动某个通道，或查「为什么不显示」 | `docs/facts.md` 对应的事实，文首有目录 |
| 改界面或配额口径 | `docs/facts.md` 的「设计决定」 |
| 做回归验收，查没目测过的路径和候选 | `docs/handoff.md` |
| 判断一件活派不派 `orchestrator` | `docs/handoff.md` 的「Orchestrator 适用性」 |
| 跑探针、提交、发布、部署，或踩到 PowerShell、git 的坑 | `docs/workflow.md` |
| 查上游 API 形态、Slot 表、Context 要点 | `docs/api-notes.md` |
| 找某个决定或某个 bug 的来龙去脉 | `docs/progress.md` 按版本，`docs/snapshots.md` 按日期 |
