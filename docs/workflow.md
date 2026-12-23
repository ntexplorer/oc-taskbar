# 开发工作流详档

现行命令以 AGENTS.md「命令」为准。本文件是完整步骤、配方和踩过的坑，跑探针、提交、发布、部署，或遇到 PowerShell、git 的怪现象时读。各节正文是 2026-12-23 瘦身前 AGENTS.md「开发工作流」对应条目的原文（见历史提交中的旧版），按句拆成了段落并加了小标题，文字未改；之后新增的做法写在各节开头的「现行」里。

原文里的指针对照：「事实 N」「已验证事实」在 `docs/facts.md`；「第 N 条」「技术进度」在 `docs/progress.md`；「接续指引」和验收清单在 `docs/handoff.md`；「开发工作流」「提交」「发布」在本文件；收工快照在 `docs/snapshots.md`；「本文件」「本文档」指当时的 AGENTS.md。

## 环境

> **现行（2026-12-23）**：opencode 会话的 shell 工具用 `pwsh -NoLogo -NoProfile -NonInteractive -Command` 启动，不加载 profile，`[Console]::OutputEncoding` 是 `gb2312`。要在管道里匹配或读取原生命令的中文输出，先在同一条命令开头执行 `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8`。实测 `git show HEAD:AGENTS.md | Select-String '收工快照'`：设置前读到 49 行、0 命中，设置后 97 行、5 命中。下面「2026-12-04 同族新坑」的第 ② 条和「提交」一节的第 ② 条说的就是这个现象，根因是输出编码。

opencode **v2.6.4**（2026-12-22 核实；插件 API 仍可用，见事实 24⑨——**升级 opencode 后先跑「基线三件套」再对比源码树**）；CLI 用 `opencode.cmd`，PowerShell 会拦截 .ps1（`npx` 同理用 `npx.cmd`）；Node v24.22.3（自带 TS 类型剥离，单测直接 import `statusline.ts`）；插件**不需要** npm i / node_modules（peer 依赖由宿主提供）；**网络**：GitHub 直连时好时坏——坏时 `Recv failure: Connection was reset` 或无输出挂起（2026-11-25 实遇）；失败时重试或改用可用网络通道，网络命令一律加硬超时（git 另设 `GIT_TERMINAL_PROMPT=0`）。fetch 是否成功看退出码与 `.git/FETCH_HEAD` 的内容，不看其 mtime（fetch 一开始就截断该文件）。

### PowerShell 的坑

**PowerShell**：插值字符串里的 `$(…)` 括号不配对会让整段脚本不执行（只报 exit 1、无输出）；未定义变量不报错、当空值继续跑（`- ((Get-Date) - $t0)` 当场抛错、丢一行输出）——格式化优先用 `-f`，脚本跑完先核对输出行数是否齐全。

### 2026-12-04 同族新坑

**2026-12-04 同族新坑**：①`Get-WmiObject Win32_Process` 的结果在管道里是 Deserialized 对象，`$_.ConvertToDateTime($_.CreationDate)` 报「找不到方法」——按启动时刻筛进程改用 `Get-CimInstance`（`CreationDate` 已是 DateTime）；

②`node --test` 的输出在控制台里 `#` 会变乱码，`Select-String '^# tests'` 恒 0 命中——匹配不含 `#` 的模式（如 `tests \d+$`）

## 部署与无头探针

> **现行（2026-12-23）**：跑 `pwsh -NoProfile -File scripts\probe.ps1`，基线三件套的第 ③ 步用它，不用手工配方。脚本做的事：设 `OC_TASKBAR_PROBE`、启动客户端、等 14 秒（`-Seconds N` 可改）、只清理自己启动的进程，输出逐项判定和最后一行 `PROBE PASS` 或 `PROBE FAIL`，退出码 0 通过、1 失败、2 客户端没起来或脚本自己出错；没被接住的异常由脚本级的 trap 兜底，同样输出 `PROBE FAIL (crashed)`。调用要用 `pwsh -NoProfile -File`：用 `-Command "& 脚本"` 调用时，脚本给出的退出码 2 传到进程外会变成 1（2026-12-23 在 pwsh 7.7.1 上实测）。它不回显探针日志原文，也不打印今日花费的金额和配额的错误原因，只报这些值有无。判定项：
>
> - 必须出现的八行：`setup`、`store create #N`、`footer body`、`jobs N running=M`、`stats today cost=…`、`quota`、`commands`（`statusline`、`quota`、`completed` 三个都在即可，顺序不限）、`model events subscribed`。
> - 探针里的 `… fail` 行：`jobs`、`quota`、`commands`、`model events`、`stats today` 算失败；`fx`、`bucket`、`git` 等算警告。
> - 某个配额 provider 是 `error`，或 `errors` 不是 `-`，只给警告。那是上游没应答，不是插件坏了；插件自己的失败会写 `quota fail` 行，已经由上一条判失败。
> - TUI 日志里启动之后要出现带 `plugins=N` 的 reconcile 行，且没有 `LoadError`。
> - TUI 日志的行形状是 `timestamp=2026-12-23T01:48:02.815Z level=INFO … component=plugin … plugins=15`，时间是 UTC。格式变了这项会直接报失败，不会拿旧行蒙混过去。
> - 残留进程数必须是 0。统计口径与清理相同：命令行带 `--print-logs`，并且进程是 `opencode.exe` 或命令行里含 opencode 这个子串（不分大小写）；别的进程即使碰巧带这个标记也不杀。读不到创建时间的带标记进程不杀，但计入残留。探针期间新出现的、不带标记的 `opencode.exe` 多半是客户端拉起的后台服务，会保留并给警告，警告里带 PID。
> - 部署副本：比对仓库根目录下的全部 `*.ts`、`*.tsx` 和 `package.json`，任何一侧多出文件或内容不一致都给警告并写出文件名。探针测的是部署副本，改完代码要先 robocopy。
>
> 警告不影响退出码，读结果时要把 `WARN` 行也看一遍。探针期间有其他任务结束（出现 `notify send` 行）会提示结果可能受干扰。临时文件在 `%TEMP%\opencode\probe-<时间戳>.{log,stdout.txt,stderr.txt}`：干净通过时删除两个转储，只留探针日志；有失败或警告时三个都保留，路径写在 `temp files kept:` 行里。每次运行后只保留最新 10 组探针文件，更旧的自动删除。反向测试的做法：把一个只 sleep、不写探针行的假 `opencode.cmd` 放进一个目录，把该目录放到 PATH 最前面再跑脚本，预期八行全判缺失、退出码 1。2026-12-23 的实测结果记在 `docs/snapshots.md` 当天的快照里。

`robocopy <repo> "$env:USERPROFILE\.config\opencode\plugins\oc-taskbar" /MIR /XD .git`，TUI 热重载；无头探针：`Start-Process opencode.cmd --print-logs [-c]` 重定向日志 + 12s 杀进程（2026-10-23 实测 taskkill /T 只杀 cmd 壳、opencode.exe 子进程泄漏——上午探针累计泄漏 16 个僵尸进程连着服务；清杀法：`Get-WmiObject Win32_Process -Filter "name='opencode.exe'" | Where-Object CommandLine -match '--print-logs' | ForEach-Object { Stop-Process $_.ProcessId -Force }`）（注意 dump 文本是会话内容回显 + 增量渲染拆 cell，**不可 grep 验证渲染**，用 OC_TASKBAR_PROBE 或真实终端）。

### 2026-11-25 改进配方（实测 0 残留、不新建会话）

**2026-11-25 改进配方（实测 0 残留、不新建会话）**：设 `$env:OC_TASKBAR_PROBE=<临时文件>` 后 `Start-Process opencode.cmd -ArgumentList '--print-logs' -WorkingDirectory <仓库> -RedirectStandardOutput/-RedirectStandardError <临时文件> -PassThru`，等 14s，再杀「cmd 壳 PID + 命令行含 `--print-logs`、不含本脚本特征且晚于启动时刻的进程」（排除自身进程祖先链）；2.4.1 下 `--print-logs` 连的是后台 `opencode.exe serve --service`，渲染 New session 屏但不建会话。探针文件每行带 ISO 时间戳，健康判据=`setup`、`store create #N`、`footer body`、`jobs N running=M`、`stats today cost=…`、`quota …=ok`、`commands statusline,quota,completed`。

### 探针必须单独运行

**探针必须单独运行**：与其他 shell 命令并行时，探针客户端里的插件实例会把它们的结束当成「后台任务完成」，发一条合并通知（2026-11-25 收工复跑实遇，`notify send n=2 ok=true`，可能响一声）；探针日志还会原样回显这些命令的全文，并行命令里别放敏感内容。收工清点后台任务时，可读探针的 `total=… agents=… terminals=…` 与 `jobs N running=M` 行作为服务端全景（`roots=1` 是当前会话自身，`shells` 含执行探针的那条命令本身）

## 验证循环

> **现行（2026-12-23）**：`labels.ts` 拆出后，esbuild 打包 93.0 kb / 0 错误，`npm test` 459 项全过（`statusline.ts` 175 项加 `labels.ts` 284 项），探针跑 `pwsh -NoProfile -File scripts\probe.ps1`。三件套都不做类型检查：esbuild 和 `node --test` 只把类型擦掉，仓库也没有装 typescript。值的悬空引用 esbuild 会报错，`Lang`、`Pack` 这类纯类型引用不会报，跨模块改类型时要人工核对。下面的数字是历史参照。

改 tui.tsx → **基线三件套**（① `npx.cmd --yes esbuild tui.tsx --bundle --packages=external --format=esm --jsx=automatic --jsx-import-source=@opentui/solid --outfile=<临时文件>`，v1.6.3 为 66.7 kb / 0 错误、v1.7.0 为 74.1 kb / 0 错误、v1.8.0 为 77.7 kb / 0 错误、v1.9.0 为 95.2 kb / 0 错误；

② `npm test` = `node --test`，跑 `test/statusline.test.mjs`（v1.6.3 为 65 项、v1.7.0 为 95 项、v1.8.0 为 124 项、v1.9.0 为 172 项）；

③ 上面的无头探针，v1.7.0 起健康判据里的配额行为 `quota ds=… glm=… mm=… mmHost=www.minimax.cn errors=…`，v1.8.0 起 `ds`/`glm`/`mm` 的取值是 `ok|none|gone|error`，v1.9.0 起行为 `quota ds=… glm=… mm=… mmPayg=… mmHost=… errors=…`）→ robocopy 同步 → 真实 TUI 看侧边栏 → 开个后台任务看计数变化。

### 真实 TUI 目测的记录纪律

**真实 TUI 目测的记录纪律**（2026-11-25 两次被对抗审查指出）：请用户目测前先给数值化预期（几行、各是什么、结束后几个 ✅、多久消失）；记录时只写「概括性反馈」，不逐字引用用户原话，不把概括反馈写成逐项通过，也不用「干净重启」「不丢」这类用户没说过的词。

### 口径类判断别复制两份

**口径类判断别复制两份**（2026-12-04：footer 漏了 GLM 周窗口；侧栏与 `/quota` 的「5h 已用才列」各写一份后漂移）——放 `statusline.ts` 纯函数并加单测，调用方只读函数

### 改了 `labels.ts` 的行为之后

**改了 `labels.ts` 的行为之后做一次变异检查**（2026-12-23）：`npm test` 全过只说明已有断言没被改坏。再在临时副本里把相关逻辑故意改坏，比如改一个比较符、删一个分支；每条变异跑一遍测试，确认都至少让一个用例失败。有变异活下来就补用例，直到全部杀死。仓库里的文件不动。2026-12-23 首轮 29 条变异杀死 27 条，活下来的是「`git show`、`git diff`、`git blame` 的查看类列表」和「`positional` 对 `/` 开头开关的剥离」；补 5 条用例并再加 2 条变异后，31 条全部杀死。对抗审查随后指出三处不在这份清单里的空洞：`describeShell` 的 `;` 分隔符、`cleanTitle` 对 `「」`、`（）`、`-` 的剥离、通知与状态文案的输出值。补 30 条用例（24 条是中英文文案的字面量，5 条是 `cleanTitle` 的边界字符，1 条是 `describeShell` 的分号分段）并把变异扩到 59 条后，全部杀死。复审又指出两处：`cleanTitle` 对单引号和半角括号的剥离。补两条用例、两条变异后是 61 条，全部杀死。变异检查只证明清单里的改坏方式会被抓住，所以改了 `labels.ts` 的行为时，要同时想清楚该往清单里加什么。

## 发布

改 `package.json` 版本 + `CHANGELOG.md` → 提交 → `git tag -a vX.Y.Z -m vX.Y.Z` → `git push` + `git push origin vX.Y.Z` → `gh release create vX.Y.Z --title vX.Y.Z --notes-file … [--latest]`。历史 tag 已补齐到 v0.1；旧版本 Release 顶部标 Historical，并注明它们面向 opencode 2.1–2.2、当前 2.3.0+ 请用最新版。`package.json` 永远不要加 `main`/`exports`。社交预览图需在 GitHub 仓库 Settings → Social preview 手动上传 `assets/social-preview.png`（1280×640；GitHub API 不支持设置，源文件 `assets/social-preview.svg` 保留以便重渲染；已上传并核对 `og:image`）。

## 提交

> **现行（2026-12-23）**：本仓启用 `.githooks/commit-msg`（拦 BOM）与 `.githooks/pre-commit`（提交前检查作者/提交者邮箱必须是 GitHub noreply 地址，并扫描暂存内容里的敏感模式）。新克隆后执行一次 `git config core.hooksPath .githooks`，并把 `user.email` 设为 GitHub noreply 地址（仓库级配置不随 clone 传播，地址取任一提交的作者字段）。注意 `hooksPath` 会整体替换默认的 `.git/hooks` 目录，放在那里的自定义钩子从此不再运行，本仓那里只有 sample 文件；钩子脚本由 `.gitattributes` 固定为 LF 行尾。写说明文件用编辑器的 write 工具，或者 `[IO.File]::WriteAllText($p, $s, [Text.UTF8Encoding]::new($false))`：pwsh 7.7.1 的 `Set-Content -Encoding UTF8` 不带 BOM，Windows PowerShell 5.1 的带。下面各节是这些坑的来龙去脉。

conventional commits（`feat(slot): ...`、`docs: ...`）；远程已建（2026-10-23）：`github.com/ntexplorer/oc-taskbar`（public，MIT）——提交后 `git push`；若 push 直连失败，等待重试或走 `gh api` 通道；部署按 README 的安装说明（clone + 复制到插件目录），本仓只管插件本体。

### 坑：多行或含引号的提交说明

**坑：多行/含引号 commit 消息别用 `git commit -m "..."`**——PowerShell 里 `\"` 不是转义（是给 cmd 的），消息会被截断成 pathspec 报错（2026-10-26 实测）；且 PowerShell 5.1 的 `Set-Content -Encoding UTF8` 带 BOM 会混入提交标题。正解：here-string 写临时文件 + **无 BOM** 写盘（`[IO.File]::WriteAllText($path, $msg, (New-Object System.Text.UTF8Encoding($false)))`）+ `git commit -F $path`；已混入 BOM 时 `git commit --amend -F`（重写文件去 BOM）+ `push --force-with-lease` 修复。

### 2026-11-25 同族新坑

**2026-11-25 同族新坑**：①`git commit --amend -F` 只提交暂存区——用编辑工具改完没 `git add` 就 amend，结果只换了提交说明、内容还留在工作区，还被推了上去（当天两个审查修正提交因此说明与内容错位，晚间经用户同意合并为一个并 `--force-with-lease`）；提交或 amend 之后必须确认 `git status` 干净，再推送。

②在 pwsh 里拿 `git show HEAD:<path>` 的输出匹配中文恒为 0 命中（按控制台编码解码成乱码），据此判断「没提交进去」是错的——核对已提交内容用 blob 哈希（`git rev-parse HEAD:<path>` 对 `git hash-object <path>`）或用 read 工具读文件。

③对抗审查要在推送之前做，先推后审只能靠追加提交修。

### 提交邮箱

**提交邮箱**：本仓全部历史提交、tag 与后续新提交统一使用 GitHub 的 noreply 地址（地址见任一提交的作者字段）。`.githooks/pre-commit` 会拒绝非 noreply 身份；仓库级 `git config user.email` 不随 clone 传播，新克隆必须自行设置或使用全局 noreply 配置。不要在公开文档里抄写个人邮箱。

**隐私自检**：公开仓不得包含密钥/令牌、个人邮箱、会话 ID 或标题、私有仓名、本机绝对路径、机器/网络/临时目录细节、真实余额/花费/用量数据和用户原话。`.githooks/pre-commit` 会拦已知模式与邮箱，真实金额等语义内容仍须人工检查；提交前用 `git grep` 扫当前树，历史重写后再扫全部可达 blob。

### 改写已推送的历史

**改写已推送的历史**：合并或 amend 已推送的提交后用 `git push --force-with-lease`（远程在此期间有别人的新提交会拒绝）——之前 fetch 过就要写显式旧值：`git push --force-with-lease=refs/heads/main:<远程旧值> origin main`，否则租约等于远程现值、起不到保护作用；推送后用 `git ls-remote origin refs/heads/main` 核对（直连偶发超时，30 秒无返回就换 `gh api repos/ntexplorer/oc-taskbar/git/ref/heads/main --jq .object.sha`）。

### 2026-11-25：合并审查修正提交的做法

2026-11-25 晚合并审查修正提交的做法：`git commit-tree <旧树> -p <父提交> -F <说明文件>` 生成合并后的提交（文件树与原来两个提交叠加后的结果逐字节一致），再 `git reset --soft <新提交>` 把其后的收工文档改动留在暂存区，改完文档后重新提交；推送前先过对抗审查。

### 历史重写注意

- `git filter-repo --replace-text` 不改提交说明，必须同时加 `--replace-message`；filter-repo 会删除 `origin`，之后 `gh release delete/create` 必须显式 `-R <owner>/<repo>`（曾因无仓库上下文静默失败）。
- 重写只能改变当前可达历史；GitHub 上重写前的不可达 commit 对象仍可能按旧 SHA 访问（实测），彻底清除需删除重建仓库或联系 GitHub Support。旧 SHA 也不要留在 issue 评论、release 正文或文档里。重建会清空仓库级设置（social preview、issue/release 对象 ID 等）；social preview 需在 Settings → Social preview 重新上传 `assets/social-preview.png` 并核对 `og:image`。
- 历史重写会改变全部 commit/tag 哈希，文档里尽量引用版本号而不是 commit hash；重写前把备份放在仓库外，验收完成后清理。

### 2026-12-04 同族新坑

**2026-12-04 同族新坑**：①只改提交说明用 `git commit --amend --only -F <无 BOM 文件>`，工作区未暂存改动保持不动（改完确认 `git status` 仍是预期的未暂存列表）；

②GitHub 直连不稳时 `git push` 间隔几秒重试，`git ls-remote` 同样会失败，远程 SHA 用 `gh api …/git/ref/heads/main --jq .object.sha` 核对；

③本文件的收工快照行前缀是 `- **收工快照（日期）**：`（带粗体），edit / 脚本替换的锚点必须连 `**` 一起给。
