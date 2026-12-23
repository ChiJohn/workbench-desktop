# Orca 风格工作台信息架构与交互重排设计

- 日期：2026-12-22
- 仓库：`D:\job\code\workbench-desktop`
- 基线说明：直接基于当前工作区已有的未提交改动（`ContextDrawer.tsx`、`FileInspector.tsx`、`ProjectFilesPanel.tsx`、`ProjectList.tsx` 工作树展开、`sendToTerminal.ts`、`worktreeShared.ts` 以及已移除的 `ua/*`、`ProjectGitCard.tsx`）增量演进，不回滚现有修改。

## 1. 目标与核心问题

当前工作台经过多期功能叠加后，存在 4 个主要交互问题：

1. **外壳层叠过重，入口分散**：顶栏 `Toolbar`、活动栏 `ActivityBar`、左栏 `ProjectList`、右栏 `ContextDrawer`、终端 `LogPanel` 五层并行，切项目、开终端、看 Git、开面板各自有 2–3 个入口。
2. **「互相盖住」代替「统一标签页」**：`ProjectDetail`、`FileInspector`、`workspace`（任务/Multica/接口/汇报/知识/收藏）、`terminalInMain`、`settings` 之间靠显隐遮挡切换；`src/renderer/src/stores/ui.ts` 积累了 `returnWorkspace`、`prevLogDock`、`terminalInMain`、`workspaceFullscreen` 等联动状态，关闭面板后难以预期回到哪里。
3. **终端形态过于繁琐**：`LogPanel` 同时提供 `workspace / bottom / left / right / maximized` 5 种停靠模式、弹出独立窗口、`当前 / 全部` 筛选以及两排标签，切换成本高。
4. **高频与低频混杂**：`ActivityBar` 平铺 9 个图标，低频的汇报/知识/收藏与高频的项目/工作树/任务权重相同；`ProjectDetail` 底部混入了 Apifox 地址、双击打开方式、小程序根目录等配置项。

本次重排借鉴 Orca 的核心交互模型：

- **左栏单主轴**：移除独立 `ActivityBar`，左栏顶部只留高频入口，主体是项目/工作树树，底部收口新增项目、低频「更多」菜单与设置。
- **主区统一 Tab + 双分屏**：终端、脚本日志、文件、Diff、All Changes、Multica、Apifox、工作页面全部统一为 Tab；按项目/工作树隔离 Tab 上下文，支持左右/上下双分屏（不再用「项目概览」占主区 Tab）。
- **右栏轻量检查器**：仅在工作树上下文显示，承载「概览 / 文件 / Git」（提交历史收进 Git 内部折叠分区）；把常用入口、脚本、小程序发版、CNB 构建放到右栏，边看终端/日志/Diff 边操作。
- **沉浸式设置页**：全屏覆盖并带 `← 返回工作台`，仓库级配置从项目详情页归位到「设置 → 仓库」。

## 2. 总体布局

应用壳层从五区收敛为「**极简顶条 + 三栏**」：

```text
┌────────────────────────────────────────────────────────────────────────┐
│ 极简顶条：品牌/当前上下文面包屑 │ 搜索入口 │ 主题 · 助手 · 便利贴 · 右栏开关 │
├──────────────────┬───────────────────────────────────┬─────────────────┤
│ 左栏（可调宽/收起）│ 主区（统一 TabBar + 1/2 分屏组）    │ 右栏（检查器）    │
│ • 总览            │ [Tab1][Tab2][+]          [分屏]   │ [文件|Git|历史]  │
│ • 任务 (badge)    ├─────────────────┬─────────────────┤                 │
│ • 搜索 (Ctrl+P)   │ 分屏组 A         │ 分屏组 B (可选) │ 文件树 / 改动 /  │
│ ──────────────── │                 │                 │ 分支 / 工作树 /  │
│ ★ 置顶            │ 终端 / 日志 /    │ Diff / 文件 /   │ 入口/脚本/发版/  │
│   项目 A          │ 日志 / 文件 /    │ Multica /       │                 │
│     ├ main  [AI] │ Diff / 网页      │ Apifox          │ (home/全局页时   │
│     └ feat  [>]  │                 │                 │  自动隐藏)       │
│ ──────────────── │                 │                 │                 │
│ [+ 项目][更多][⚙] │                 │                 │                 │
└──────────────────┴─────────────────┴─────────────────┴─────────────────┘
```

### 2.1 移除与保留

- **移除**：`ActivityBar.tsx` 及其 CSS 网格列。
- **保留但瘦身**：`Toolbar.tsx` 仅保留：
  - 左侧：品牌标识（点击回 `home` 总览）+ 当前上下文面包屑（如 `easygoods / feat-cart`）。
  - 中间：精简命令面板触发条（`Ctrl+P`）。
  - 右侧：暖浅/暗黑主题切换、助手（`Ctrl+Alt+A`）、便利贴（待办/便利贴）、右栏开关（仅工作树上下文可见，快捷键 `Ctrl+\`）。
  - 移除顶栏上的全局 `Fetch` 与 `刷新` 按钮：全局 `Fetch all` 与状态刷新移至「总览」页头；单仓库 Git 刷新已在右栏 Git 标题栏中存在。
- **左栏（`ProjectList.tsx` 升级为 `WorkspaceSidebar`）**：
  - 宽度默认 `236px`，可拖动 `180px–420px`，支持折叠为窄条或完全收起（双击分隔条恢复默认）。
  - 顶部高频区：`总览`、`任务`（保留未完成数量角标）。
  - 中部工作区树：按 `置顶` + `项目类型` 分组；项目可展开工作树。每行显示状态点、名称/分支、多工作树数量、运行中 `AI` / `▶` 标记；悬停出现 `+ 终端` 快捷按钮（直接在该工作树打开新的终端 Tab）。
  - 底部固定区：`＋ 新增项目`、`更多` 弹出菜单（`汇报` / `知识` / `收藏`，点击在 `home` 上下文以 Tab 打开）、`设置`（齿轮图标，进入沉浸式设置页）。
- **右栏（`ContextDrawer.tsx`）**：
  - 仅当 `activeContext.kind === 'workspace'` 且项目 `available` 时显示；在 `home` 上下文（总览/任务/汇报/知识/收藏）或 `settings` 打开时自动隐藏。
  - 精简为 3 个视图：`概览`（原 `ProjectDetail` 瘦身迁入：常用入口、脚本、小程序发版、CNB/智能体状态、跳转「设置 → 仓库」）、`文件`、`Git`（按 Orca 风格重构，含「改动 / 已贮藏 / 历史」折叠分区，见 §3.4）；移除与左栏重复的 `WorktreeSwitch` 下拉。
  - 点击文件或改动文件时，在 `focusedPaneId` 对应的分屏组中打开/激活 Tab。

## 3. 统一上下文、Tab 与分屏模型

### 3.1 上下文作用域（`per_worktree`）

工作台有两类互斥的激活上下文：

- **`home` 上下文**：key 固定为 `'home'`。承载全局页面：`总览`、`任务`、`汇报`、`知识`、`收藏`（也可在此上下文打开 `Multica` / `Apifox` / 无项目终端）。
- **`workspace` 上下文**：key 为 `ws:<projectId>:<normalizedWorktreePath>`（通过现有 `terminalWorktreeKey` 归一化 Windows 路径大小写与斜杠）。每个项目工作树拥有**独立的一组 Tab 和分屏布局**。

切换规则：

- 点击左栏「总览 / 任务 / 更多→汇报|知识|收藏」：切到 `home` 上下文并打开/激活对应 Tab。
- 点击左栏某个项目或工作树：切到对应 `workspace` 上下文。主区直接恢复上次活跃的 Tab；如果该工作树首次打开且没有 Tab，则展示轻量的空状态快捷入口（`新建终端` / `启动 AI` / `All Changes` / `Multica` / `Apifox`）并自动默认聚焦右栏 `概览`，不再强制生成 `overview` Tab。
- 在某个工作树点击左栏悬停的 `+ 终端`：切到该工作树，并新建/聚焦一个终端 Tab。
- 跨工作树查找运行中的终端/日志/已打开 Tab：通过 `Ctrl+P` 命令面板列出所有上下文的 Tab 和运行中会话，选中后自动切上下文并聚焦该 Tab。

### 3.2 Tab 类型定义

在 `src/shared/workbenchLayout.ts`（纯函数模块，可独立做 Vitest 单测）中定义：

```ts
export type WorkbenchContextKey = 'home' | `ws:${string}`

export type WorkbenchTab =
  | { id: string; kind: 'terminal'; title: string; shellId: string; projectId: string | null }
  | { id: string; kind: 'run'; title: string; runId: string; projectId: string }
  | { id: string; kind: 'file'; title: string; projectId: string; path: string }
  | { id: string; kind: 'diff'; title: string; projectId: string; path: string }
  | { id: string; kind: 'changes'; title: string; projectId: string }
  | { id: string; kind: 'multica'; title: string; url?: string }
  | { id: string; kind: 'apifox'; title: string; url?: string }
  | { id: string; kind: 'page'; page: 'home' | 'tasks' | 'reports' | 'knowledge' | 'bookmarks'; title: string }

export type PaneId = 'primary' | 'secondary'
export type SplitDirection = 'none' | 'row' | 'col'

export interface PaneState {
  id: PaneId
  tabIds: string[]
  activeTabId: string | null
}

export interface ContextLayout {
  tabs: Record<string, WorkbenchTab>
  panes: { primary: PaneState; secondary: PaneState }
  splitDirection: SplitDirection
  splitRatio: number // 0.25 ~ 0.75，默认 0.5
  focusedPaneId: PaneId
}
```

去重与复用规则：

- `page` / `file` / `diff` / `changes` / `multica` / `apifox` 按稳定 ID 去重（同一上下文内再次打开直接激活已存在的 Tab，若它在另一分屏组则聚焦那个分屏组并激活）。
- `terminal` 按 `shellId`、`run` 按 `runId` 绑定；每次新建终端生成新 `shellId` 和新 Tab。
- 任意 Tab 均可关闭；当最后一个 Tab 被关闭时：
  - 若 `splitDirection !== 'none'` 且当前是 `secondary` 或 `primary` 空了，自动收起分屏并聚焦剩余分屏组。
  - 若整个上下文只剩 0 个 Tab：`workspace` 上下文显示轻量空态快捷面板（`新建终端` / `启动 AI` / `All Changes` / `Multica` / `Apifox`）；`home` 上下文自动补一个 `page: 'home'`（总览）Tab。

### 3.3 双分屏规则

- **最多 2 个分屏组**（`primary`、`secondary`），支持 `none` / `row`（左右）/ `col`（上下），中间拖动分隔条调整 `splitRatio`（`0.25–0.75`）。
- Tab 栏右侧提供：`+` 下拉菜单（新建终端、启动 AI 终端、打开 Multica、打开 Apifox、在工作树内也可跳到总览/任务）、分屏切换按钮（开启左右分屏 / 切为上下分屏 / 关闭分屏）。
- **分屏操作**：每个 Tab 支持右键或快捷按钮「在右侧打开 / 移到另一栏」。分屏打开时，默认把当前上下文的另一个 Tab 或新建一个终端放进 `secondary`。
- **原生 `WebContentsView` 单实例约束**：`multicaView` 与 `apifoxView` 在主进程各只有一个 `WebContentsView` 实例。
  - 允许 `左侧终端 + 右侧 Multica`、`左侧 Diff + 右侧 Apifox` 等跨类型分屏。
  - `MulticaWebPage` 与 `ApifoxWebPage` 仅在「当前上下文、被某分屏组激活、且非设置页覆盖、且未弹窗遮挡」时传入 `active=true`；其余状态传 `active=false`（调用 `view.cover(true)` 保活但不重载）。
  - 同一种网页（如 `multica`）在全局只允许存在一个活跃渲染槽位；切换上下文后若新上下文也有 `multica` Tab 且处于激活状态，视图自动迁移并调整 bounds。
- **独立弹出终端窗口**：保留 `useTerminalWindow.ts` 的能力，在终端 Tab 右键/标题动作中提供「弹出到独立窗口」，关闭弹窗后自动停靠回原工作树对应的 Tab；彻底移除 `bottom / left / right / maximized / workspace` 5 种停靠模式以及 `LogPanel` 中的 `当前 / 全部` 范围切换条。

- **取消 `Multica` 常驻审查侧栏（`IssuePanel`）**：
  - 本地 diff 查看、勾选文件和常规 commit 全部统一由右栏 `Git` 面板和 `All Changes` 承担，不再在 Multica 网页右侧自动展开 `IssuePanel` 造成四栏挤压与能力重复。
  - `MulticaWebPage` 顶条仅在检测到当前单子为 `in_review` 或 `done` 时按需展示 1–2 个轻量按钮，保留 3 个右栏没有的独有协同动作：`打回 @智能体`、`通过并提交`、`回填 / 打开任务卡`（点击「查看改动」直接切右栏 `Git` 并打开 `All Changes`）。

### 3.4 右栏 Git 面板与 `All Changes`（对齐 Orca）

右栏 `Git` 视图不再平铺 6 个文字按钮、不再重复放置 `WorktreeSwitch` 下拉，也不再让「贮藏全部 / 撤销选中」和主提交按钮抢权重：

- **顶部上下文与同步条**：
  - 左侧：当前分支下拉（`BranchSwitcher`）+ 同步角标（`↑ahead ↓behind` / `无上游`）。
  - 右侧：紧凑图标动作组（`刷新`、`Fetch`、`Pull`、`Push`、`⋯` 更多菜单）。
  - `⋯` 更多菜单收纳低频操作：`新建分支`、`合并分支`、`贮藏全部`、`撤销选中`、`在浏览器打开远程仓库`。
- **紧凑提交框（紧接顶部，吸顶不随列表滚动）**：
  - `textarea` 支持 `Ctrl+Enter` 直接提交；无改动时收起或禁用。
  - 底部单行动作栏：左侧是 `AI 生成` 图标按钮 + AI 工具切换（`claude / cursor / codex`）；右侧是单一主按钮 `提交 (N)`。
- **「查看全部改动（All Changes）」入口**：
  - 改动分区顶部提供 `All Changes` 按钮，点击在聚焦分屏打开合并 Diff Tab（新增 `WorkbenchTab` 类型 `kind: 'changes'`，同一上下文唯一去重），集中展示所有变更文件的 diff，支持逐文件折叠/展开和批注发送到终端。
- **文件改动列表（悬停出操作，默认极简）**：
  - 每行显示：`勾选框 + 文件名 + 弱化目录后缀 + 增删/状态色标（M / A / D / ?）`。
  - 平时不铺文字按钮；鼠标悬停该行时才出现 `打开原文` 与 `撤销` 图标按钮。
  - 分区标题右侧提供 `全选/取消` 与 `⋯`（或全部撤销）入口。
- **可折叠「已贮藏」分区**：
  - 默认紧凑显示 `已贮藏 (N)`；展开后每行悬停显示 `弹出恢复` / `丢弃` 图标按钮。
- **可折叠「提交历史 / Git Graph」分区（取代原独立「历史」Tab）**：
  - 放在 `Git` 面板底部（位于「改动」「已贮藏」下方，默认折叠或记住用户折叠状态）。
  - 后端扩展 `gitService.history()` 仅需追加 `%P`（父提交 hash 列表）与 `%D`（`HEAD` / 本地分支 / 远程分支 / tag 装饰），并支持 `all`（全部引用拓扑视图）与单分支切换。
  - 前端新增零依赖纯函数模块 `src/shared/gitGraph.ts` 计算泳道列号、连线线段与颜色，用轻量 SVG 渲染类似 Orca 的紧凑 Git Graph（支持分叉、合并曲线、多色泳道、`HEAD`/分支/tag 徽标）。
  - 顶部保留紧凑筛选条（`全部分支 / 当前分支`、按作者筛选），支持分页加载更多；点击提交行展开该次提交的变更文件列表，点击文件直接**在主区聚焦分屏打开对应提交的 Diff Tab**（也可从「查看大图/宽视图」动作在主区展开完整 Git Graph Tab）。

## 4. 终端与脚本日志保活

- 底层 `xterm` 实例仍由 `src/renderer/src/terminals.ts` 持有，`useShells` 和 `useRuns` 状态库不变。
- 新建 `TerminalTabView.tsx`：封装单个 `shellId` 或 `runId` 的 xterm 容器挂载、ResizeObserver、右键复制、查找条（`Ctrl+F`）、重命名、清空、复制全部、停止脚本、弹出窗口操作。
- 切换 Tab、切换工作树或切换分屏时，只卸载/重挂容器节点（`attachTerminal`），**不**调用 `disposeTerminal`，**不**结束子进程。
- 脚本运行（`ScriptList`、`ReleaseCard`）触发后，自动在当前工作树的 `focusedPaneId`（若正在分屏且另一栏是终端，可在另一栏或当前栏）打开/激活对应 `run` Tab。
- `insertIntoTerminal`（来自 `FileInspector` / `DiffView` 的「填入终端」「发送批注到终端」）优先写入**当前上下文中最近聚焦的运行中终端 Tab**；若当前上下文没有运行中终端，则提示或在该工作树新建一个终端 Tab 后写入。
- 退出/关闭终端 Tab：若进程仍在运行，弹出与现有行为一致的确认框；确认后关闭 PTY 并移除 Tab。

## 5. `ProjectDetail` 迁入右栏「概览」与沉浸式设置页

### 5.1 沉浸式设置页（`Settings.tsx`）

- 点击左栏底部 `设置`（或 `Ctrl+,`）进入全屏双栏视图，覆盖主区与右栏，但不销毁任何工作树 Tab、终端会话或网页视图。
- 左侧设置导航顶部新增醒目的 `← 返回工作台` 按钮（同时响应 `Esc` 返回，输入框聚焦且内容变化除外）。
- 在 `SETTINGS_GROUPS`（`src/shared/settingsCatalog.ts`）中新增 `repos` 分组（名称：`仓库`），紧跟 `general` 之后：
  - 展示所有已登记仓库列表，可搜索、新增、编辑、移除。
  - 选中仓库后管理该仓库的所有配置项：
    - `Apifox 网页地址`
    - `双击默认打开方式`
    - `小程序根目录`（仅 `miniapp` 类型）
    - `工作树管理`（复用现有 `ProjectWorktreeManager`）
  - 保留「设置页搜索」与 `Ctrl+P` 直达具体设置项（包括直达某仓库配置）。

### 5.2 右栏「概览」面板（原 `ProjectDetail` 瘦身迁入）

- 按 300px 左右窄栏重排为紧凑垂直面板，使脚本/发版/入口与主区终端/日志/Diff 可以同屏并存：
  - 头部：项目名、类型徽标、置顶星标、`⚙ 配置`（跳转「设置 → 仓库」）。
  - `常用入口` 卡片：工作台终端、AI 终端菜单、Cursor IDE、外部终端、资源管理器、微信开发者工具（小程序）、远程仓库、关联 Multica 项目、接口文档（若已配置）、更新检索。
  - `小程序发版`（仅 `miniapp`）、`脚本`、`RepoAgentCard`、`CnbCard`。
- 主区不再挂载 `overview` Tab；移除原 `ProjectDetail` 底部的「编辑/添加接口入口」内联表单、「双击打开」下拉、「小程序根目录」输入框以及危险的「移除」按钮（统一收进「设置 → 仓库」）。

## 6. 状态收敛与模块边界

### 6.1 废除的 `ui.ts` 状态

在改造完成后，逐步移除 `src/renderer/src/stores/ui.ts` 中的以下互相耦合字段：

- `workspace`、`openedWorkspaces`、`returnWorkspace`、`workspaceFullscreen`
- `logOpen`、`logDock`、`prevLogDock`、`terminalDetached`、`mainTerminalTarget`、`logTab`、`lastShellId`
- `inspectorTabs`、`activeInspectorKey`

### 6.2 保留与新增的状态

- **保留**：`projectId`（由 `activeContext` 派生或同步，减少其他组件改动面）、`settingsOpen`、`settingsTarget`、`search`、`taskKey`、`taskTab`、`localTaskTarget`、`todoTarget`、`issueId`、`dismissedIssueId`、`multicaUrl`、`multicaNav`、`apifoxUrl`、`apifoxNav`、`apifoxPageUrl`、`apifoxTitle`、`apifoxApi`、`deposit`、`projectEditor`、`dispatchDraft`、`reportDraft`、`collapsedCards`、`sidebarCollapsed`、`assistantOpen`、`stickyOpen`、`commandOpen`、`vaultSearchOpen`、`contextTab`（收敛为 `'overview' | 'files' | 'changes' | null`）、`lastContextTab`、`theme`。
- **新增**：
  - `activeContextKey: WorkbenchContextKey`
  - `layouts: Record<WorkbenchContextKey, ContextLayout>`
  - `detachedShellId: string | null`（记录当前被弹出到独立窗口的终端 Tab）
  - `lastFocusedShellByContext: Record<WorkbenchContextKey, string>`（支撑 `insertIntoTerminal` 与 `Ctrl+\`` 切换）
- **核心纯逻辑模块**：`src/shared/workbenchLayout.ts`
  - 只负责不可变状态计算：创建上下文、打开/去重/激活/关闭 Tab、分屏开启/切换/关闭、跨栏移动 Tab、清理已退出或已删除项目的 Tab。
  - 不依赖 React / Electron，配套完整 Vitest 测试（取代旧 `workspaceNav.test.ts` 中被替换的遮挡用例）。

### 6.3 快捷键表

| 快捷键 | 行为 |
|---|---|
| `Ctrl+P` | 命令面板（项目/工作树/已打开 Tab/运行中会话/任务/设置项） |
| `Ctrl+T` | 在当前聚焦分屏组新建终端 Tab |
| `Ctrl+Shift+T` | 在当前聚焦分屏组新建聊天 Tab；不在项目上下文时打开 AI 助手 |
| `Ctrl+N` | 打开「新建任务」弹窗（焦点不在 `.xterm` 内时生效）；弹窗内 `Ctrl+Enter` 创建并查看 |
| `Ctrl+W` | 关闭当前聚焦 Tab（焦点不在 `.xterm` 内时生效） |
| `Ctrl+PageUp` / `Ctrl+PageDown` | 在当前分屏组内切换上一个/下一个 Tab |
| `Ctrl+Shift+D` | 切换当前上下文的左右分屏（开/关） |
| `Ctrl+\`` | 聚焦当前上下文最近使用的终端 Tab；若已在终端中则聚焦回上一个非终端 Tab 或新建终端 |
| `Ctrl+\` | 展开/收起右栏检查器（仅工作树上下文） |
| `Ctrl+Shift+E` / `Ctrl+Shift+G` | 右栏切到 `文件` / `Git` |
| `Ctrl+,` | 打开/返回沉浸式设置页 |
| `Esc` | 设置页中返回工作台；其他弹窗按现有优先级关闭 |

*注：焦点位于 `.xterm` 内时，`Ctrl+W` 优先交给终端用于删词；此时关闭终端 Tab 可通过关闭按钮、`Ctrl+F4` 或命令面板。*

### 6.4 持久化

- 将工作区 Tab 布局（不含进程对象，仅持久化可恢复的 `file` / `diff` / `changes` / `multica` / `apifox` / `page` Tab 以及 `splitDirection` / `splitRatio` / `activeContextKey`）按节流写入 `localStorage`（key: `wb.workbenchLayouts.v1`）。
- 终端与脚本日志属于运行时会话，重启后不自动恢复；但运行中的 `shell` / `run` Tab 与上下文绑定关系在应用运行期间始终保存在内存中。
- 若读取到的持久化数据格式非法或引用的 `projectId` 已不存在，安全回退到默认 `home` 上下文或单 `overview` Tab。

## 7. 边缘情况与错误处理

- **项目被移除或路径失效**：从 `registry` 刷新发现 `projectId` 不存在时，清理对应的 `ws:<projectId>:*` 布局（若当前正处其中则切回 `home` 总览）。
- **工作树被移除**：工作树列表刷新后，若某个非主工作树已不存在，关闭其非运行中 Tab 并切回同项目主仓库上下文；若仍有运行中终端则保留提示。
- **窗口过窄**：主区宽度 `< 720px` 时临时以单栏渲染 `focusedPaneId`（保留 `splitDirection` 状态，窗口拉宽后自动恢复双分屏），避免两栏都被挤成不可读宽度。
- **弹窗盖住 `WebContentsView`**：在 `useEmbeddedView.ts` 的 `ABOVE_PANEL` 选择器中补上新菜单选择器（如 `+` 新建菜单、`更多` 菜单），确保菜单不被原生网页视图遮挡。
- **全局 `Ctrl+Alt+*` 快捷键与托盘**：完全保持不变。

## 8. 分期落地路线

每期结束都必须通过 `pnpm typecheck` 与 `pnpm test`，并保持应用可运行：

- **P1 — 统一壳层、左栏主导航与 Tab 状态模型**
  - 新增 `src/shared/workbenchLayout.ts` 及单测。
  - 在 `ui.ts` 接入 `activeContextKey` / `layouts` 状态与动作。
  - 移除 `ActivityBar.tsx`，升级 `ProjectList.tsx`（顶部总览/任务 + 底部新增/更多/设置），瘦身 `Toolbar.tsx`。
  - 把瘦身后的 `ProjectDetail` 迁入右栏 `ContextDrawer` 的 `概览` Tab（`概览 | 文件 | Git`，`HistoryPanel` 收进 `Git` 折叠分区）。
  - 重构 `MainStage.tsx` 为统一 TabBar（先单栏承载 `file`、`diff`、`changes`、`multica`、`apifox`、`page` 及工作树空态快捷入口）。
- **P2 — 终端/日志入 Tab、双分屏与 `LogPanel` 退场**
  - 拆分 `TerminalTabView.tsx` 与单终端弹窗逻辑（复用 `useTerminalWindow.ts`、`terminals.ts`）。
  - 删除底部/左/右/最大化/主区 5 种停靠模式及 `当前/全部` 筛选条。
  - 实现 `primary / secondary` 左右/上下双分屏、拖拽比例条、窄屏自动单栏折叠、`Tab` 右键菜单（「在另一栏打开」「弹出窗口」）。
  - 接通 `Ctrl+T` / `Ctrl+W`（避开 xterm）/ `Ctrl+Shift+D` / `Ctrl+\`` 与 `insertIntoTerminal` 新路由。
- **P3 — 沉浸式设置页与仓库配置归位**
  - `Settings.tsx` 增加 `← 返回工作台` 与 `Esc` 返回，`settingsCatalog.ts` 新增 `repos` 分组并接入 `ProjectWorktreeManager`、`Apifox` 地址、默认打开方式、小程序根目录、编辑/移除。
  - `ProjectDetail.tsx` 移除配置项与「移除」按钮，增加跳转「设置 → 仓库」入口。
  - 更新 `CommandPalette.tsx` 支持检索所有上下文的已打开 Tab、运行中会话及新「仓库」设置项。
- **P4 — 工作流打通与冗余清理**
  - 「派给终端 AI」直接在目标工作树打开新终端 Tab；「派给 Multica」与 Apifox 跳接口直接按分屏打开或聚焦对应 Tab。
  - 补齐 `gitService.history()` 的 `%P / %D` 字段与 `src/shared/gitGraph.ts` 泳道算法（含 Vitest 单测），在 `Git` 面板接入 SVG Git Graph 折叠分区与提交文件主区 Diff。
  - 删除废弃的 `workspaceNav.ts` 遮挡函数/旧样式，清理 `ui.ts` 与 `styles.css` 中不再使用的状态与规则，更新 `readme.md`。

## 9. 验收标准

- 移除 `ActivityBar` 后，所有原入口（总览 / 任务 / Multica / 接口 / 汇报 / 知识 / 收藏 / 终端 / 设置）均可 1–2 次点击直达。
- 切换项目或工作树时，主区整组 Tab 随上下文切换，原有终端进程、脚本输出、Multica/Apifox 登录态和页面状态不丢失。
- 左右分屏可同时展示「终端 + Diff」、「终端 + Multica」或「文件 + Diff」，原生网页视图不遮挡弹出菜单且随窗口 resize 同步更新 bounds。
- 关闭任意 Tab、收起右栏或退出设置页后，视图状态完全可预测（不再出现「不知道会回到哪一页」）。
- 仓库配置项全部归位到「设置 → 仓库」，项目详情页只保留高频操作与运行状态。
- `pnpm typecheck`、`pnpm test`、`pnpm build` 全部通过。