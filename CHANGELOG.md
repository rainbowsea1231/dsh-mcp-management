# CHANGELOG

## 1.2.0 — 2026-12-14

`dsh-mcp-management-plus` 首个公开发布版本：社区维护的 fork，基于
[benzBrake/dsh-mcp-management](https://github.com/benzBrake/dsh-mcp-management) 1.1.1（MIT）。
包名 `dsh-mcp-management-plus`，功能 = 上游 1.1.1 + 下面这些改动。

**修复**

- `POST /api/mcp-management` 的 Fetch 路由补上 `requestBody: 'buffered'`：
  DSH 0.2.3-alpha.4+（含 0.3.0-rc.2）里请求体为空导致的 `HTTP 400 invalid client-request envelope`
  与随之出现的「插件已更新，重启后生效」误报，一起消失。`tests/apply.test.mjs` 增加回归断言。
  同一修复已提交给上游 PR #2。

**新增：跨作用域复制**

- 「设置 → MCP」的服务器行新增「复制到项目」/「复制到全局」按钮：把已保存的配置（含停用状态、
  环境变量、请求头、超时）原样复制到另一个作用域，源配置不变；目标同名时先确认再覆盖。
- 新 RPC 动作 `copy`：`{ from, to, name, dir?, replace?, overwrite? }`；错误码
  `invalid-scope` / `same-scope` / `not-found` / `duplicate-name` / `file-invalid`；
  落盘沿用 `writeServersFile`（`.bak`、文件头）并对目标作用域 `resync` 立即生效。
- `PROTOCOL_REVISION` 3 → 4（`REQUIRED_REVISION` 同步）：旧宿主上的复制按钮禁用，
  热更新后照旧提示重启 DeepSeek Harness。

**fork 整理**

- 包名 `dsh-mcp-management-plus`；仓库/问题链接改到 fork；`README.md` 增加 Plus 说明与英文 README。
- 补齐 MIT `LICENSE`（保留原作者署名）与 `NOTICE.md`；CHANGELOG 在本节之后保留上游记录。
- 测试 43 条：保留并修正 1.0.0 时代的 apply / host / import / parity 测试（去掉过时的浏览器导航测试），
  新增两条 host copy 测试 + 三条设置面板接线测试（不带真浏览器与真 React，跑 client.js 并点击复制按钮）；
  `scripts/check.mjs` 校验新包名、模块 id、版本/协议、fork 改动与归属文件。
- 与上游 1.1.1 相同的插件 id 与 RPC 路径；**不能和原版同时启用**，先卸载 `dsh-mcp-management`。

## 上游更新记录（1.1.1 及更早）

## 1.1.1 — 2026-12-10

- README 顶部新增 **DSH Hub**（dsh-center）推荐：MCP 管理之外还带 AGENTS.md 规则、Git 分支工作台与 Skills 管理。
- 项目级 `.dsh/mcp.yml` 新建后自动热挂载，此前需等下一次重载或重启。
- 全局清单清空后即时拆除挂载，「已连接会话」计数随之归零。
- 真实补丁测试改为按本机夹具动态生成保留名单。

## 1.1.0 — 2026-11-19

- 新增项目级 MCP 管理弹窗，可按侧边栏工作区独立查看、探测与重载配置。
- 支持从 Claude Desktop 与 Codex 配置导入 MCP，并在预览确认后写入。
- 重绘项目目录卡片与路径输入控件，补充英文 README 并整理用户指南和开发文档。

## 1.0.2 — 2026-11-06

面板整页换成 Bootstrap 5 语汇，新增**输入框里的 `/mcp` 指令**与**会话页签 MCP**，项目下拉改用侧边栏名字；
同时修掉三处会外溢的问题（样式通配命中宿主输入框、缺宿主版本提示、设置导航重复图标）。
`PROTOCOL_REVISION` 抬到 2：插件热更新后需重启 DeepSeek-Harness 宿主侧才生效。

### 指令与会话页签

**/mcp 指令**

- 输入框里直接管 MCP：`/mcp` 列清单、`/mcp on|off <名字>` 启停、`/mcp add <名字> <URL|命令>` 新增、
  `/mcp rm`、`/mcp test`（真起进程 / 真发 `tools/list`）、`/mcp init`、`/mcp reload`、`/mcp help`。
- 指令只是**第二个入口**，不重写落盘：新增 `src/host/command.js`，把 verb 映射到 `rpc.js` 里那批
  `opSave` / `opToggle` / `opRemove` / `opInit` / `opReload`，`.bak`、文件头、重挂、错误码与面板完全同一套，
  所以「面板能做的」和「指令能做的」不会漂。注册走 `ctx.inject(['commands'])`，服务不在时静默跳过。
- 两条刻意的注册选择：**不声明 `input`**（声明了宿主的输入框会先用 leadingInput 认领，得再按一次回车，
  `/mcp off github` 就不再是一行的事）；**`recordInput: false`**（`--env` / `--header` 里可能是密钥，
  整行不进会话日志，回执里也只回显名字与目标）。
- 作用域：`add` 默认写项目清单（`--global` 抬到全局）；启停 / 删除 / 测试走 auto —— 项目里有就用项目，
  否则全局有就用全局，输出里写明实际作用到哪个作用域；同名两份靠 `--global` / `--project` 指定。
  会话拿不到工作目录时**不猜 `process.cwd()`**，`add` 直接要求加 `--global`。
- `add` 的开关边界：过了目标那一格，不认识的 `--xxx` 一律当服务器参数（MCP 自己就爱用 `--stdio`），
  只有别的子命令才把未知 flag 当拼错；`--` 之后全部当参数。
- `add` 多一道跨作用域检查：全局已有同名时不再写进项目（反之亦然）。同一会话同时看得见两份清单，
  同名两行会抢同一个 `serverName`，面板拦不住这种情况，指令这里先挡下来并给出「先 `/mcp rm <名字> --global`」。
- 输出按宿主的命令卡片排：首行是「全局 N 个（M 启用）· 项目 …」的摘要，正文落进 `<pre>`（按作用域分组、
  `●` 启用 / `○` 停用、名字与传输对齐），每个作用域最多 20 个；坏文件、重名、找不到、字段不合法都是一句话
  加下一步，不抛、也不动正在跑的挂载。
- Web 上裸敲 `/mcp` 还会弹服务器选择器：`commandUi.decorate({ name: 'mcp' })`（同名只能用 decorate，
  `register` 会撞上宿主命令直接抛），选项按「项目 / 全局」分组、停用的带「已停用」角标，选中即执行
  `/mcp on|off --global|--project <名字>` —— 回执照样落成一条指令卡片。服务用 `ctx.inject(['commandUi'])`
  按需取，旧宿主没有这个模块时面板照旧，只是没有弹窗。
- popupSelect 的规格按 `dsh-client-ui-commands` 的真契约写死两条：**`searchLabels()` 是函数**
  （宿主 `open()` 第一行就 `spec.searchLabels?.()` 现调，传对象字面量直接 `TypeError`，而这个异常是从
  Enter 的 pick 路径同步抛出去的 —— 弹窗不出现、斜杠菜单卡住、输入框跟着不能打字），**`group` 是
  `{ name, label }`**（`group?.name` 归组、`label` 当吸顶标题，写成字符串会让两个作用域并成一组且没标题）。
- `package.json`：`dsh.client.inject` 补 `@deepseek-ai/dsh-client-ui-commands`，`engines.dsh` 抬到
  `>=0.2.2-rc.1`（`commands` 与 `dsh-client-ui-commands` 都从这版起，也正是当前运行版本）。
  指令在宿主那半，**插件更新后要重启 DSH 才会出现**。
- 用例 +27：`tests/command.test.mjs` 24 条（分词 / 解析、list 四态、增删启停、auto 作用域、
  跨作用域同名、无项目目录、坏文件 `--force`、假探测），`tests/apply.test.mjs` 加注册形状与一次真落盘，
  `tests/client.test.mjs` 加选择器选项映射与 `onSelect` 的接线；`scripts/check.mjs` 与 `tests/parity.test.mjs`
  的 `__internals` 白名单跟着加 `parseMcpArgs` / `runMcpCommand` / `registerMcpCommand`（行为基线快照不重生成）。

**会话页签**

- 新增会话页签 **MCP**（注册到宿主的 `conversation.view`，`order: 20`，排在「对话 / 轨迹」后面）：
  打开就是当前会话项目的 MCP 清单 —— 项目目录、`mcp.yml` 状态、每个条目的启停与「测试」，末尾附全局清单
  的一眼预览（只读）。
- 目录反查放进宿主：`state` / `save` / `remove` / `toggle` / `init` / `import` / `reload` 的 project 作用域
  现在按 `dir` → `session` → 当前会话目录依次取。页签只传 `sessionId`，宿主先查活着的 agent
  （`agent.id` 或 `session.header.id` 命中），再查 `sessions` 服务的会话头（会话刚开、agent 还没建时只有
  这条路能成），所以客户端不用自己拼 `.dsh/mcp.yml`。
- `resync` 比对项目目录改用 `samePath`（分隔符 / 大小写不敏感），和列表、挂载的判定保持一致。
- 设置页与页签共用同一套 RPC：增删改 / 导入仍只在「设置 → MCP」，页签只做「看一眼 + 就地开关」。
- 页签的样式按宿主的样子重画：不再套设置页的 `.mp-panel` / `.mp-btn`，改用 `--dsw-alias-*`、
  `--dsw-radius-*`、`--dsh-content-font-*` 这些宿主 token（14px gutter、30px 行高、24px ghost 按钮、
  11/17 圆角 badge），深色主题与用户字号自动跟随；空态、错误改用内联 notice 而不是整块面板。

### 重启提示与项目下拉

**重启提示（`PROTOCOL_REVISION` 2）**

- 插件热更新只换浏览器那半，宿主那半要等 DSH 重启。两份代码对着跑时用户看到的是
  「侧边栏 5 个项目、下拉只有 2 个」这种怪现象 —— 面板不知道对面是旧代码，只能照旧渲染。
  现在宿主在 `state` 里回 `revision`（`constants.js` 的 `PROTOCOL_REVISION`，本轮 = 2），
  面板比自己的 `REQUIRED_REVISION` 小（旧宿主根本不发这个字段，按 0 算）就在标题下面挂一条
  橙色提示，只说两句人话：**插件已更新，重启 DeepSeek-Harness 后生效** + **重启前项目下拉可能不全，
  也可以直接在「项目目录」里填路径**。两边版本（`旧版 / 需要 2`）收进这一块的 `title`，
  排障悬停才看，正文不摆。
- 只在拿到 `state` 之后判定（首屏 loading 不闪）；版本对上就整块消失，没有「以后不再提示」的开关 ——
  该提示的时候它就该在。
- 提示块照抄 Bootstrap 5 的 `alert-warning`：浅色 `#fff3cd` / `#ffe69c` / `#664d03`，深色
  `#332701` / `#664d03` / `#ffda6a`（宿主切暗色是 `body[data-ds-dark-theme]`）。原来只有一圈半透明橙边
  加 `#f08c00` 橙字压在透明白底上（对白底约 2.8:1），一眼扫过去发虚；正文的 `opacity` 也从 `.62` 提到 `.9`。
  `.mp-alert`（报错块）顺带换成 `alert-danger` 那套实底，免得两块提示一个实一个空。
- `npm run check` 多一条静态对齐：`client.js` 的 `REQUIRED_REVISION` 必须等于
  `constants.js` 的 `PROTOCOL_REVISION`，只改一边会直接被拦下来。
- 用例 +3：宿主 `state` 带 `revision`；旧宿主（没这个字段）出提示，且版本号在 `title` 里；版本对上不出。

**项目下拉**

- 「已知项目」下拉不再把 `value` 写死成 `""`：以前选完立刻被弹回占位项「选择已知项目…」，看不出
  当前是哪个项目，点当前那一条更是毫无反应（本来就是它，界面也不动）——看着就像「选不了默认项目」。
  现在绑定当前目录，选中态停在当前项目上；重复选当前项目不再空发一轮 `state` RPC。
- 选项文案改成**侧边栏显示名**，全路径退到选项的 `title` 里（以前是一长串路径，42ch 下还会被截断）。
  名字撞了才补上完整路径，免得两个同名工作区分不出来；输入框的 `datalist` 也带上名字。
- 新增 `src/host/workspaces.js`：清单先问 `workspaceRegistry` 服务（`list()` 就是侧边栏顺序，改名立刻跟着变），
  服务不在时退回读 `~/.dsh/storages/workspace.json`（同一个 domain，按 `global.workspaceIds` 排序）。
  `state` 返回的 `projects` 因此多了 `title`，顺序也变成侧边栏顺序，不再按路径字典序；
  只有 agent 在跑、没登记成工作区的目录仍旧列在末尾。
- 用例：宿主三条（侧边栏名字与顺序 / 落盘兜底 / 未登记目录落在末尾），浏览器两条（下拉停当前项目、
  选项写名字；换项目才发 RPC）。

### 界面

**设置导航图标**

- 设置导航里「MCP」那一行不再顶着两个图标（MCP mark + 宿主齿轮）。宿主的设置导航现在有
  `settings.section.icon` 槽，图标改成注册进这个槽（`id` 与 `settings.section` 相同，宿主按
  `only: row.id` 只借给本页），旧的「认领 `nav button` + 打 `data-mcp-nav` + CSS `::before`
  叠图」补丁连同它的样式、MutationObserver 一起删掉 —— 那套在 `navIcon` 外面多包了一层
  `<span>` 之后失效，`> svg{display:none}` 藏不掉齿轮，就多出一颗。
- `McpNavIcon({ size })` 直接返回内联 SVG（`viewBox="0 0 180 180"`、`stroke="currentColor"`、
  尺寸跟宿主给的 `size`），选中态跟着导航文字色走。
- `tests/client.test.mjs` 换成两条新用例：`settings.section.icon` 注册的 `id` 必须等于设置页签的
  `id`；渲染结果是三条 path、`currentColor` 描边的 16px SVG。

**界面重写：整页换成 Bootstrap 5 观的样式层**

- 以前面板只有一层薄 CSS：圆角 4~8px、字号 11~13px 混排、颜色靠 `rgba(127,127,127,.3)`
  现拼，行高和留白全靠手调，一窄就挤成一坨。现在 `client.js` 的样式段整体重写，按
  **Bootstrap 5 的参数表**落一套：3px/6px 焦点环（`0 0 0 .2rem` 半透明品牌色）、`.375rem`
  圆角的按钮 / 输入框、`.5rem` 圆角的卡片、`0.25rem .75rem` 的按钮内距、500 字重的按钮文字、
  999 圆角的胶囊与徽章、`font-size:.8125rem` 的正文。**不引入 bootstrap.css**：宿主是整页
  DOM，塞一份全局 CSS 进去会连宿主自己的按钮一起改掉，所以只复刻外观参数，全部限定在
  `mp-` 前缀下。
- 新增一层调色板变量（`--mp-body` / `--mp-muted` / `--mp-border` / `--mp-surface-*` /
  `--mp-primary` / 语义色 soft 版），`:root` 给浅色表，`body[data-ds-dark-theme]` 换成
  Bootstrap 的深色变体 —— 明暗两套不用再在每个选择器里各写一遍。
- 提示框改成 Bootstrap 的 `.alert` 三件套（底色 + 描边 + 深字）：警告 `#fff3cd/#ffe69c/#664d03`、
  错误 `#f8d7da/#f5c2c7/#58151c`，深色下换成 `#332701` / `#2c0b0e` 那套。以前的橙色文字压白底
  对比度只有 2.8:1，扫一眼发虚。
- **服务器清单**改成 `list-group` 观感：外面一张 1px 描边的圆角卡片，行与行之间一道分隔线，
  hover 抬底色；操作按钮收成 `btn-group`（相邻按钮共用圆角切分），探针结果那颗胶囊跟着按钮走。
- **编辑表单**改成「标签 / 控件」两列栅格，标签列按最长文案定宽（`max-content`），不再出现
  「环境变量（每行 KE…」被截成省略号；窄于 560px 时整列塌成上下排布。表单顶部多一行标题
  （「添加 / 编辑」），输入框按 Bootstrap 的 `padding:.3rem .55rem` + 6px 圆角，`select` 换成
  自绘箭头（内联 SVG，不依赖字体）。
- 顶部页签从自制的 tab 条换成 **分段控制器**（`mp-seg`）：一枚药丸底托着一格白底选中项，
  键盘焦点有焦点环。
- **会话页签**（对话区里那份）跟着统一：两节各一张清单卡片，行是「图标 + 名字 + 状态 Tag + 操作」，
  名字与停用 Tag 收进 `.mp-vrow-body` 一格，按钮被挤到第二行时名字不会被拉散；空态用虚线
  占位框。原来的全局清单只有一排裸 Tag（看不出是清单、也看不出启停），现在与项目清单同样式，
  行尾补上 `stdio` / `http` 的传输 Tag。
- 顺手修掉一个只在渲染时才炸的旧 bug：编辑表单里 `fields[name]` 把变量名当成了字符串键
  （`name` 在那个作用域里没有定义），只要有一台服务器点了「编辑」就会抛 `ReferenceError`，
  表单根本出不来。现在走 `fields.name`。
- `tests/client.test.mjs` 跟着对齐：`.mp-vchips` 拆掉了（全局清单改用 `.mp-rows` + `.mp-vrow-body`），
  用例改锁「两节各一张清单卡片 / 名字与 Tag 收在同一格」；「复制为 JSON」按钮因为前面多了一行
  表单标题、文案不再重复，用例改成按 `title` 抓按钮；「停用不再用 badge 说」这条改成锁
  `mp-target` 不存在 + 行上的 `.off` + 按钮变「启用」。全仓库 86 条用例仍全绿。
- 视觉自检：`.tmp-preview/view-preview.mjs` 与 `.tmp-preview/panel-preview.mjs` 用真实 CSS 复刻
  会话页签与设置页，在 723 / 430 两档宽度、明暗两套主题下各出一张图，并量每行的溢出
  （全部 `overflow=false`）。

**样式作用域收口与横向撑宽**

- 之前为了压宽写过 `.mp-root *,.mp-view *{box-sizing:border-box;min-width:0}` 和一条**跨二者的通配**
  `:is(p,div,span,label,strong,section){overflow-wrap:anywhere}`。`.mp-view` 的后代通配是不该有的：
  这一栏和对话页签、输入框长在同一棵 DOM 里，通配一旦命中输入框（改 `width` / `min-width` / `box-sizing`），
  整页的输入框就能被拽宽。现在 `.mp-view` 一个后代通配都没有，宽度约束只写在具体元素上
  （`.mp-view-hint` / `.mp-view-notice` / `.mp-head p` 各自 `overflow-wrap:anywhere`）。
- 横向撑宽：`.mp-panel` / `.mp-list` / `.mp-form` / `.mp-import` / `.mp-rows` / `.mp-view` 都补了
  `min-width:0;max-width:100%`，文本节点兜一条 `overflow-wrap:anywhere` —— 长路径、长 URL、长服务器名
  只在自己那格里省略或折行。用宿主右栏骨架（列方向 flex、子项 `min-width:auto`）逐块量过：拿掉约束时
  `.mp-view-hint` / `.mp-view-notice` / `.mp-head` 会把容器撑到 537~627px，加上之后全部等于容器宽度。
- `.mp-vrow-acts` 从 `flex:none` 改成 `flex:0 1 auto;flex-wrap:wrap;max-width:100%`：探针结果 + 两个按钮
  在 360px 下放不下时整组折到第二行（而不是把行撑出卡片）；`.mp-vrow-body` 补 `max-width:100%`。
- 对话页里这一栏不该再自己当滚动区：`.mp-view` 的 `overflow:auto` 会跟对话区抢滚动、
  内容被压在输入框上方那块小窗里。现在靠 `flex:1;min-height:0` 跟随宿主内容区一起滚，
  落在输入框之上的那一块归宿主管。
- 分组标题右侧的会话数改成自己 `margin-left:auto`，不再靠插入一个弹性占位：换行时空占位会被挤到
  第二行开头，把这段文字推到奇怪的位置。

**计数单位改成「个」**

- 面板里的「台」全换掉：MCP 是**配置条目**，不是机箱，量词用「个」（`1 个` / `共 2 项` / `已导入 1 项`）。
  会话页签的分组标题原来显示「0 台」「1 台」，现在统一成「个」；宿主侧 `/mcp` 指令的摘要与列表
  （`全局 N 个（M 启用）`）一并改，免得面板和指令两套量词。

**复制为 JSON**

- 编辑表单底部（「取消 / 保存」左边）加**复制为 JSON**：把当前草稿按 `mcp.yml` 的字段摊成
  `{"mcpServers":{"<名字>":{…}}}` 塞进剪贴板 —— 可以直接发给别人，也能原样贴回「粘贴 JSON 导入」。
- 复制的是**保存要落盘的那一份**：与表单共用同一份 `payloadOf()`，字段集合、`enabled: false`
  才出现的省略规则、env / headers 的解析全部一致，不会出现「复制出来」和「存进去」两套。
  名字空着时用 `mcp` 占位兜住映射的键（保存那一步照旧拦空名字）。
- 剪贴板先走 `navigator.clipboard.writeText`，非安全上下文 / 被拒（页面没聚焦、iframe 收紧权限）
  时退回 `textarea + execCommand("copy")`；按钮文案换成「已复制」并在 1.6s 后自动撤回，
  失败则显示「复制失败」。
- 用例 +1（全仓库共 86 条）：`tests/client.test.mjs` 锁 JSON 形状与键名、按钮回执与自动撤回，
  以及保存发出去的 payload 没有因为抽函数而漂。

## 1.0.1 — 2026-10-28

**发布工具**

- 新增 `scripts/bump-version.ps1`（`npm run version:bump`）：`package.json` 的 `version`、
  `constants.js` 的 `PLUGIN_VERSION`、`CHANGELOG` 的 `## 未发布` 三处一次改完，改完顺带跑
  `npm run check`；收 `patch` / `minor` / `major` / 显式 `x.y.z`，`-DryRun` 只看不改。
- `scripts/publish.ps1` 在「版本已存在」时直接给出 bump 命令，不用再翻文档。

## 1.0.0 — 2026-10-28

**发布 / 按名字安装**

- 包现在能被插件页「添加插件」按名字装：去掉 `private`，补 `license` / `repository` / `homepage` / `bugs` /
  `keywords` / `publishConfig`；`engines.dsh` 声明 `>=0.2.1-rc.3`（插件页装之前先查，不满足直接
  `incompatible-version`，连 pnpm 都不跑）；`js-yaml` 与 `@modelcontextprotocol/sdk` 进 `dependencies` ——
  注册表装的副本没有 profile 那层兜底，得自己带上。
- 新增 `npm run pack:check`（`npm pack --dry-run`），发布前确认 tarball 里真有 `src`、`cordis.patch.yml`、README。
- `npm run verify` 两种安装都认：补丁条目来自 profile 的 `cordis.patch.yml`（link）或包内 bundle patch
  （按名字装）都算过；`repo-sync` 对注册表/副本安装只告警，不再报版本不一致。

**界面**

- 服务器行不再显示 `mcp__<name>__*` 这种拼出来的工具前缀，行首直接是 MCP 自己的名字（同样是 `title`
  里的完整前缀，悬停可看）；JSON 导入预览里也改成名字 + 传输方式 + 目标。
- 列表不再显示传输方式、停用 pill 和目标（命令 / URL）列：一行只剩「名字 + 操作组」，目标与传输方式
  回到编辑表单里看；停用状态靠整行 `.off` 变暗 + 按钮变「启用」表达，pill 只留给探针结果。
- `.mp-sname` 重新排版：13px/600 等宽、`letter-spacing:.015em`、`flex:1 1 0;min-width:8ch` ——
  名字吃掉行内剩余宽度，成为这一行的主标识，窄面板下才单行省略（`title` 里有全名）。

**修复**

- 服务器行的四个操作（测试 / 启停 / 编辑 / 删除）收进同一个容器 `.mp-sacts`，作为一个整体靠右换行：
  面板变窄时不再出现「测试」留在第一行、其余三个掉到第二行并贴左的错位。目标列改成可伸可缩
  （`flex:1 1 20ch`，下限 10ch、上限 46ch），放不下时先折 URL 而不是拆按钮；探针结果 pill 也跟着按钮走。
- `tests/client.test.mjs` 加一个结构用例，锁住「四个操作按钮必须在同一个组里、顺序不变」。

## 1.0.0 — MCP 管理面板

DSH 设置页里的 MCP 管理器：全局与项目两级清单，面板里加完即热生效，不用手写 `cordis.patch.yml`。

**功能**

- 两个作用域：全局（`<profile>/mcp.yml`，所有项目所有会话）与项目（`<项目>/.dsh/mcp.yml`，只在该工作目录的会话）。
- 项目清单挂进会话自己的 Agent 作用域，靠 `dsh-scope` 隔离；全局挂插件自己的 root 作用域。
- 面板：每台服务器一行，显示工具前缀 `mcp__<name>__*`、传输方式、目标，带启停 / 编辑 / 删除 / 测试
  （测试真起进程或发一次 `tools/list`，报工具数与延迟）。
- 加服务器两条路：逐字段填写，或**粘贴 JSON 导入** —— 认 `mcpServers` / `servers` / 数组 / 裸映射 / 单台对象，
  兼容 `type` 同义词、`baseUrl`、`command` 数组、`env: ["K=V"]`、代码围栏 / BOM / 尾随逗号；
  导入前 400ms 停顿自动预览（识别格式、台数、同名冲突、被跳过的条目），同名默认跳过、可勾选覆盖。
- 文件四态（`missing` / `empty` / `ok` / `invalid`）都有对应动作；`invalid` 不掐断上一份可用挂载，
  写盘前把旧文件备份成 `.bak`。
- 生效时机：保存 / 删除 / 启停立即重挂；新会话在 `agent/created` 挂（最多等 1.2s）；直接改文件走 900ms 轮询；
  插件重载给现存会话补挂一次。
- 旧 `cordis.patch.yml` 顶层的 `dsh-mcp-client` 行可一键迁移进 `mcp.yml`（补丁先备份 `.bak-migrate`）。
- 设置导航里给本面板画 MCP 官方 mark：宿主的 `navIcon(id)` 只认固定几个 id，导航图标由浏览器半自行认领按钮
  + CSS 伪元素补上，拿不到 DOM 时安静退回默认齿轮。
- `scripts/install.ps1`：link 安装 / 卸载，同时维护 `dependencies`、`dsh.profile.bundles`、`cordis.patch.yml` 与
  `node_modules` 里的旧链接，幂等、带备份、`-DryRun` 只看不改。

**文件格式**

```yaml
servers:
  - name: ida
    transport: stdio         # stdio | streamable-http（省略时：有 url 即 http，否则 stdio）
    command: '...\idalib-mcp.exe'
    args: ['--stdio']
    enabled: true
```

顶层裸列表、cordis 的 `- id: / name: / config:` 写法都能读，保存时统一成上面的简洁结构。

**自检**

- `npm test`：装配、功能、JSON 导入、面板接线、导航图标认领、行为基线（42 个用例）。
- `npm run check`：包名 / 补丁行 / 模块 id / `PLUGIN_VERSION` / 入口文件 / `__internals` 键 / 行为基线快照。
- `npm run test:patch`、`npm run test:manifest`：profile 补丁行与依赖 / bundles 的 PowerShell 单测。
- `npm run verify`（`scripts/verify-install.mjs`）：按运行时真实路径验证 —— 从 `<profile>/node_modules/<包名>`
  import 插件 → 用补丁行 config 解析路径 → 真读全局与项目两个 `mcp.yml`，逐项打 OK/FAIL，退出码即结论；
  支持 `--home` / `--profile` / `--dir` / `--json`，可演练「全新 profile 装完能不能读到旧配置」。

**修复**

- `install.ps1` 往空补丁（`[]` / `[ ]` / `null` / `~` / `---` / 只有注释）追加条目时会拼出无效 YAML
  （`[]` 后面接 `- insert:`）；现在先摘掉空文档标记再补块，`patch-lines.test.ps1` 补了对应用例。
