export interface AppErrorInfo {
  code: string
  message: string
  detail?: string
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: AppErrorInfo }

export type ProjectType = 'miniapp' | 'h5' | 'admin' | 'pc' | 'backend' | 'cli' | 'other'

/** 写回 项目.md 时使用的类型文字 */
export const PROJECT_TYPE_LABELS: Record<ProjectType, string> = {
  miniapp: '小程序应用',
  h5: 'H5 应用',
  admin: '后台前端仓库',
  pc: 'PC 前端仓库',
  backend: '后端仓库',
  cli: 'CLI 仓库',
  other: '其他'
}

export interface Project {
  /** 规范化后的仓库路径 */
  id: string
  name: string
  obsidianLink: string
  repoPath: string
  type: ProjectType
  /** 表格里的类型原文；未识别的标签（如「桌面应用」）靠它保留 */
  typeLabel?: string
  note: string
  /** 路径存在且是 git 仓库 */
  available: boolean
  unavailableReason?: string
}

export interface ProjectWriteRequest {
  name: string
  repoPath: string
  type: ProjectType
  note: string
  /** 原类型单元格；类型没变时原样写回 */
  typeLabel?: string
  createHomepage?: boolean
}

export interface LookupResult {
  path: string
  pages: number
  apis: number
}

export interface CloneRequest {
  url: string
  dest: string
}

export interface CloneProgress {
  phase: 'receiving' | 'resolving' | 'other'
  percent?: number
  line: string
}

export interface SkippedRow {
  line: number
  raw: string
  reason: string
}

export interface RegistryResult {
  sourcePath: string
  projects: Project[]
  skipped: SkippedRow[]
}

export interface LastCommit {
  hash: string
  subject: string
  /** 提交时间，毫秒时间戳 */
  timestamp: number
}

export interface GitWorktree {
  path: string
  /** detached HEAD 时为 null */
  branch: string | null
  detached: boolean
  bare: boolean
  /** git worktree list 标记的 prunable（目录或 .git 链接已失效） */
  prunable?: boolean
}

export interface ProjectWorktreeCreate {
  cwd: string
  branch: string
  baseRef: string
  checkoutExisting?: boolean
}

export interface ProjectWorktreeRow extends GitWorktree {
  main: boolean
  available: boolean
  changes: number | null
  ahead?: number
  behind?: number
  /** 无法安全移除时的原因 */
  removalBlock?: string
  /** 是否可通过「强制移除」清理（如脏工作区或分离 HEAD，但不含主工作树与正在使用的目录） */
  forceRemovable?: boolean
}

export interface ProjectWorktreeRemoveOptions {
  force?: boolean
  deleteBranch?: boolean
}

export interface ProjectWorktreeRemoveResult {
  deletedBranch: string | null
  unlinked: string[]
  warning?: string
}

export interface ProjectWorktreeOverview {
  trees: ProjectWorktreeRow[]
  creation: NonNullable<TerminalTargetOptions['creation']>
}

export interface RepoStatus {
  /** detached HEAD 时为 null */
  branch: string | null
  upstream: string | null
  ahead: number
  behind: number
  changes: number
  lastCommit: LastCommit | null
}

export interface BranchList {
  current: string | null
  local: string[]
  remote: string[]
}

export interface HistoryCommit {
  hash: string
  short: string
  /** 作者时间 ISO */
  time: string
  author: string
  subject: string
  /** 父提交 hash 列表，用于绘制 Git Graph */
  parents?: string[]
  /** 原始装饰引用（如 "HEAD -> main, origin/main"） */
  refs?: string[]
}

export interface HistoryPage {
  commits: HistoryCommit[]
  hasMore: boolean
}

export interface HistoryQuery {
  /** 分支或远程引用，只用于查看；all 为 true 时忽略 */
  ref: string
  /** 为 true 时展示全部分支拓扑（--all --topo-order） */
  all?: boolean
  author?: string
  /** 有值时只看这个文件的历史，路径相对项目目录 */
  path?: string
  skip?: number
  limit?: number
}

export interface CommitFileChange {
  /** A 新增，M 修改，D 删除，R 重命名，C 复制 */
  status: string
  path: string
  oldPath?: string
}

export interface HistoryRefs {
  local: string[]
  remote: string[]
}

export type PackageManager = 'pnpm' | 'yarn' | 'npm'

export interface ScriptsInfo {
  pm: PackageManager
  scripts: Record<string, string>
}

export interface RunSession {
  runId: string
  projectId: string
  script: string
  pid: number
  status: 'running' | 'exited'
  exitCode?: number | null
  startedAt: number
}

export interface RunnerOutputEvent {
  runId: string
  chunk: string
}

export interface RunnerExitEvent {
  runId: string
  exitCode: number | null
}

export type ShellKind = 'powershell' | 'bash' | 'cmd'

export type AiTool = 'claude' | 'codex' | 'cursor'

export interface ShellAiMark {
  tool: AiTool
  /** 恢复历史时记下工具自己的会话编号；新对话还没有编号 */
  sessionId: string | null
}

export interface ShellOpenOptions {
  cwd?: string
  title?: string
  ai?: ShellAiMark
}

export interface AiSession {
  id: string
  title: string
  cwd: string
  updatedAt: string
}

export interface AiSessionList {
  /** 索引读不出来时为 false，界面改让工具自己在终端里列历史 */
  listable: boolean
  sessions: AiSession[]
}

export interface ShellSession {
  id: string
  title: string
  cwd: string
  pid: number
  kind?: ShellKind
  status: 'running' | 'exited'
  exitCode: number | null
  ai?: ShellAiMark
}

export interface ShellOutputEvent {
  id: string
  chunk: string
  seq: number
}

export interface ShellExitEvent {
  id: string
  exitCode: number | null
}

export interface ShellBuffer {
  text: string
  seq: number
}

export type OpenerKind = 'cursor' | 'terminal' | 'explorer' | 'wechat'

export interface RepoPrefs {
  /** 终端 AI 派单的项目默认模式，与 Multica 和当前 Git 视图独立。 */
  terminalExecutionMode?: TerminalExecutionMode
  pinned?: boolean
  favoriteScripts?: string[]
  apifoxUrl?: string
  /** 列表中双击项目时使用 */
  defaultOpener?: OpenerKind
  /** 覆盖自动探测的小程序根目录 */
  miniprogramRoot?: string
  /** 当前查看的 git worktree。空着表示登记的仓库目录 */
  worktreePath?: string
  /** 新建 worktree 时自动共享的 gitignored 相对路径（目录建 junction/symlink，文件拷贝） */
  worktreeSharedPaths?: string[]
  /** 构建脚本名 → 别名 / 隐藏 */
  releaseEnvs?: Record<string, ReleaseEnvOverride>
  lastUploadVersion?: string
}

export interface WorktreeSharedResult {
  linked: string[]
  skipped: { path: string; reason: string }[]
}

export interface ProjectFileEntry {
  path: string
  name: string
  kind: 'dir' | 'file'
  size?: number
  mtimeMs?: number
  ignored?: boolean
}

export interface ProjectFileListResult {
  dir: string
  entries: ProjectFileEntry[]
  truncated: boolean
}

export type ProjectFilePreview =
  | { kind: 'text'; path: string; size: number; text: string; truncated: boolean; isMarkdown: boolean }
  | { kind: 'image'; path: string; size: number; mime: string; dataUrl: string }
  | { kind: 'binary'; path: string; size: number; reason: string }

export interface ReleaseEnvOverride {
  label?: string
  hidden?: boolean
}

export interface TodoItem {
  /** 正文 hash 前 8 位 + 行号 */
  id: string
  text: string
  done: boolean
  /** multica issue identifier，如 JIN-128 */
  issue: string | null
}

export type LocalTaskStatus = 'todo' | 'doing' | 'done'

/** 工作台里手建的任务，只存在本机 */
export interface LocalTask {
  id: string
  title: string
  note: string
  status: LocalTaskStatus
  pinned?: boolean
  /** multica issue identifier，如 JIN-128。还没派单时为空 */
  issue: string | null
  createdAt: number
  updatedAt: number
}

/** 勾上待办或流转 TAPD 后，同步本机 Multica 的结果。没有关联时编号为空。 */
export interface LinkedClose {
  identifier: string | null
  warning: string | null
}

export interface TapdTransitionResult extends LinkedClose {
  /** 状态已改、备注没写上 */
  commentError: AppErrorInfo | null
}

export interface TodoToggleResult {
  items: TodoItem[]
  close: LinkedClose
}

export interface CnbBuild {
  sn: string
  status: string
  title: string
  ref: string
  event: string
  sha: string
  user: string
  createTime: string
  durationMs: number | null
  url: string
}

export interface CnbProjectBuilds {
  slug: string | null
  web: string | null
  builds: CnbBuild[]
}

/** 只表示触发成功，不表示流水线已经跑完 */
export interface CnbBuildStart {
  sn: string
  url: string
  message: string
}

/** 当前分支可以点的构建按钮，来自仓库里的 .cnb/web_trigger.yml 或 .cnb.yml */
export interface CnbTriggerOption {
  name: string
  event: string
  description: string
  env: Record<string, string>
  /** 当前分支是否落在按钮的 reg 上 */
  matched: boolean
}

export interface CnbTriggers {
  options: CnbTriggerOption[]
  /** web_trigger.yml 里的分支正则；没有这份文件时为空 */
  patterns: string[]
  /** not-cnb 不是 CNB 仓库；file 工作区里两份配置都没有 */
  missing: 'not-cnb' | 'file' | null
}

export interface CnbSummaryItem {
  projectId: string
  slug: string
  latest: CnbBuild | null
  error?: string
}

export interface QuickLink {
  name: string
  url: string
  /** 旧版侧栏置顶偏好，保留用于兼容已保存的收藏 */
  pinned?: boolean
}

export interface Prefs {
  vaultPath: string
  /** Electron accelerator 格式，唤起或隐藏窗口 */
  hotkey: string
  /** 窗口内命令面板快捷键。空字符串表示关闭，默认 Ctrl+P */
  commandHotkey?: string
  /** 独立命令搜索浮窗的全局快捷键，空字符串表示关闭 */
  globalCommandHotkey?: string
  /** Electron accelerator 格式。空字符串表示不注册 Vault 搜索快捷键 */
  vaultSearchHotkey?: string
  /** Electron accelerator 格式。空字符串表示不注册新建待办快捷键 */
  todoHotkey?: string
  /** Electron accelerator 格式。空字符串表示不注册唤起助手快捷键 */
  assistantHotkey?: string
  terminal: 'wt' | 'powershell'
  /** 开机自动启动并隐藏到托盘 */
  autoLaunch?: boolean
  /** 微信开发者工具 cli.bat 路径 */
  wechatDevtoolsCli?: string
  /** 开发者工具「安全设置」中的 CLI 访问令牌 */
  wechatDevtoolsToken?: string
  /** safeStorage 加密后的 TAPD 个人令牌（base64），不下发给渲染层 */
  tapdTokenEnc?: string
  /** safeStorage 加密后的 Apifox 访问令牌（base64），不下发给渲染层 */
  apifoxTokenEnc?: string
  /** safeStorage 加密后的 CNB 访问令牌（base64），不下发给渲染层 */
  cnbTokenEnc?: string
  tapd?: TapdPrefs
  multica?: MulticaPrefs
  report?: ReportPrefs
  knowledge?: KnowledgePrefs
  /** 项目检索稿的定时更新 */
  lookup?: LookupPrefs
  /** 克隆远程仓库时的默认父目录 */
  codeRoot?: string
  /** 顶栏收藏，未设置时用默认列表 */
  quickLinks?: QuickLink[]
  /** 悬浮助手自己的引擎和模式，不影响汇报、知识的选择 */
  assistant?: AssistantPrefs
  repos: Record<string, RepoPrefs>
}

export type ReportKind = 'daily' | 'weekly' | 'monthly'
export type ReportWriter = 'claude' | 'cursor' | 'codex'

export type CommitMessageSuggestion =
  | { source: 'ai'; message: string }
  | { source: 'local'; message: string; reason: string }
export type AssistantMode = 'ask' | 'act'

export interface AssistantPrefs {
  /** 默认 cursor-agent */
  writer?: ReportWriter
  /** 默认问答 */
  mode?: AssistantMode
}

export interface AssistantContext {
  view: string
  projectId?: string | null
  projectName?: string | null
  taskKey?: string | null
  issueId?: string | null
}

export interface AssistantMessage {
  role: 'user' | 'assistant'
  text: string
}

export interface AssistantPending {
  name: string
  label: string
  args: Record<string, string>
  summary: string
}

export type AssistantClientAction =
  | { type: 'dispatch'; tapdKey: string; title?: string }
  | { type: 'report'; kind: ReportKind; notes?: string }
  | { type: 'newProject'; name?: string; repoPath?: string }

export interface AssistantTurn {
  messages: AssistantMessage[]
  pending: AssistantPending | null
  clientAction: AssistantClientAction | null
}

export interface AssistantThreadSummary {
  id: string
  title: string
  updatedAt: number
}

export interface AssistantSession extends AssistantTurn {
  activeId: string | null
  threads: AssistantThreadSummary[]
}

export interface ReportPrefs {
  /** git 作者（匹配 user.name / email），默认 git config user.name */
  authors?: string[]
  /** 月报文件名中的姓名，默认 TAPD 昵称 */
  displayName?: string
  writer?: ReportWriter
  claudePath?: string
  cursorAgentPath?: string
  /** 留空则在 PATH 里找 codex.exe / codex.cmd。汇报、知识、助手共用 */
  codexPath?: string
  /** `类型:开始日期` → 手动补充；空字符串表示删除 */
  notes?: Record<string, string>
  reminders?: ReportReminderPrefs
}

export interface ReportReminderPrefs {
  enabled?: boolean
  /** HH:mm */
  daily?: string
  weekly?: string
  monthly?: string
}

export interface LookupPrefs {
  /** 默认开启。关掉后不再按时扫描 */
  enabled?: boolean
  /** HH:mm，默认 09:00，仅工作日 */
  time?: string
  /** 最近一次跑完的日期 YYYY-MM-DD */
  lastRun?: string
}

export interface KnowledgePrefs {
  /** 默认 cursor-agent，和汇报的写稿工具互不影响 */
  writer?: ReportWriter
  /** Obsidian.com 的路径，留空则用安装目录下的默认位置 */
  obsidianCli?: string
  /** 收件图片是否做文字和图意识别。缺省为关闭 */
  ocr?: boolean
}

export interface KnowledgeAskRequest {
  question: string
  project?: string
}

export interface KnowledgeAnswer {
  answer: string
  sources: string[]
  dropped: number
}

export interface KnowledgeSaveRequest {
  kind: 'knowledge' | 'qa'
  title: string
  project?: string
  body: string
  sources?: string[]
  task?: string
  question?: string
}

export interface InboxItem {
  name: string
  category: string
  title: string
  notePath: string
  filePath: string
  warning?: string
  error?: string
}

export interface KnowledgeDraftRequest {
  task?: string
  title?: string
  material?: string
  project?: string
}

export interface KnowledgeDraft {
  existing?: string
  title: string
  body: string
  project: string
  task?: string
}

export interface KnowledgeSearchGroup {
  file: string
  snippets: string[]
}

export interface VaultInitResult {
  path: string
  /** vault 相对路径，目录以 / 结尾 */
  created: string[]
  skipped: string[]
}

export interface HostTool {
  id: 'git' | 'node' | 'wechat' | 'multica' | 'ai'
  label: string
  ok: boolean
  /** 没找到时给同事看的说明 */
  hint: string
}

/** 包含首尾的本地日期 YYYY-MM-DD */
export interface ReportRange {
  start: string
  end: string
}

export type ReportSource = 'git' | 'tapd' | 'multica' | 'cards'

export interface ReportEntry {
  /** 稳定 id，用于排除 */
  id: string
  source: ReportSource
  /** 分组名：项目 / TAPD 项目 */
  group: string
  title: string
  detail?: string
  /** 本地时间 YYYY-MM-DD HH:mm */
  time: string
  url?: string
}

export interface ReportSourceResult {
  source: ReportSource
  entries: ReportEntry[]
  error?: string
}

export interface ReportMaterial {
  kind: ReportKind
  range: ReportRange
  sources: ReportSourceResult[]
  /** 已有报告：vault 相对路径与内容（日报为小节内容） */
  existing: { path: string; content: string } | null
  collectedAt: number
}

export interface ReportGenerateRequest {
  kind: ReportKind
  range: ReportRange
  entries: ReportEntry[]
  notes: string
}

export interface MulticaPrefs {
  cliPath?: string
  profile?: string
  /** 内嵌页面地址。默认 http://localhost:3000，也可以填云端问题列表 */
  webUrl?: string
  workspaceId?: string
  /** multica 项目 id → 仓库项目 id；空字符串表示删除 */
  projectMap?: Record<string, string>
  lastAgentId?: string
  /** 同步时挂上的本地目录怎么跑。缺省 in_place。没单独指定的项目用这个。 */
  localDirectoryMode?: 'in_place' | 'worktree'
  /** multica 项目 id → 执行模式。空字符串表示删掉，改回跟随 localDirectoryMode */
  localDirectoryModes?: Record<string, string>
}

export type MulticaAssigneeType = 'agent' | 'member' | 'squad'

export interface MulticaIssue {
  id: string
  identifier: string
  title: string
  status: string
  assigneeType: MulticaAssigneeType | null
  assigneeId: string | null
  assigneeName: string | null
  projectId: string | null
  projectTitle: string | null
  /** 对应的仓库项目 id */
  repoId: string | null
  updatedAt: string
  url: string
  tapdKey: string | null
}

export interface MulticaAgent {
  id: string
  name: string
}

export interface MulticaProject {
  id: string
  title: string
  repoId: string | null
  matchedBy: 'manual' | 'path' | 'name' | null
}

export interface MulticaRuntime {
  id: string
  name: string
  provider: string
  online: boolean
}

export interface MulticaWorkspace {
  id: string
  name: string
  slug: string
}

export interface MulticaWebProjects {
  slug: string
  projects: MulticaProject[]
}

/** 本机 Multica 的工作区、智能体和项目，供待办派单使用 */
export interface MulticaLocalCatalog {
  workspace: MulticaWorkspace
  agents: MulticaAgent[]
  projects: MulticaProject[]
}

export interface MulticaOverview {
  workspace: MulticaWorkspace
  workspaces: MulticaWorkspace[]
  /** null 表示读取守护进程状态失败 */
  daemon: { running: boolean; runningTasks: number } | null
  /** 本机守护进程注册的运行时 */
  runtimes: MulticaRuntime[]
  agents: MulticaAgent[]
  projects: MulticaProject[]
  /** 未完成（backlog / todo / in_progress / in_review / blocked） */
  issues: MulticaIssue[]
  fetchedAt: number
}

export interface MulticaComment {
  id: string
  authorType: string
  authorName: string
  content: string
  createdAt: string
}

export interface MulticaIssueDetail {
  issue: MulticaIssue
  description: string
  comments: MulticaComment[]
  /** 最后一条智能体评论 */
  conclusion: string | null
  /** 已有任务卡的 vault 相对路径 */
  card: string | null
}

export interface MulticaDispatchRequest {
  tapdKey: string
  title: string
  /** 用户在派单弹窗编辑后的描述；未传时使用 TAPD 原描述 */
  description?: string
  /** 作为正文/评论发送，不改变 Multica 的执行目录。 */
  branchNote?: string
  /** 由工作台准备本地工作树，仅将结果作为备注发送。 */
  worktree?: Extract<TerminalTargetSelection, { mode: 'create' | 'bound' }> | (TerminalTarget & { mode: 'worktree' })
  /** multica 项目 id；null 表示不归属项目 */
  projectId: string | null
  /** null 表示暂不指派 */
  agentId: string | null
  /** 这次不放进派单描述的设计稿 url、接口 target */
  align?: { skipDesigns?: string[]; skipApis?: string[] }
  /** 挂到已有 Multica 任务。空则新建 */
  issueId?: string | null
}

export interface MulticaProjectSyncResult {
  created: { title: string }[]
  updated: { title: string }[]
  /** 已经对应，且描述里已有仓库路径 */
  unchanged: number
  /** 本机目录不存在，跳过 */
  unavailable: number
  failed: { title: string; message: string }[]
  /** 挂到在线本机守护进程上的本地目录 */
  directories: { added: number; updated: number; unchanged: number; skipped?: string }
}

export interface MulticaDispatchResult {
  issue: MulticaIssue
  /** metadata 写入失败等非致命问题 */
  warning?: string
}

export type TerminalExecutionMode = 'in_place' | 'worktree'

export interface TerminalTarget {
  cwd: string
  branch: string | null
  /** 只在 detached HEAD 下用来校验是否移动到了不同提交。 */
  detachedHead?: string
}

export interface TerminalTaskBinding extends TerminalTarget {
  projectId: string
  repoPath: string
  gitCommonDir: string
  mode: TerminalExecutionMode
}

export interface TerminalTargetOption extends TerminalTarget {
  changes: number
  occupiedBy: string[]
}

export interface TerminalTargetOptions {
  defaultMode: TerminalExecutionMode
  inPlace: TerminalTargetOption | null
  worktrees: TerminalTargetOption[]
  creation?: { cwd: string; branch: string; baseRefs: string[]; suggestedBase: string; checkedOutBranches: string[] }
}

export type TerminalTargetSelection =
  | { mode: 'bound' }
  | { mode: 'create'; cwd: string; branch: string; baseRef: string; checkoutExisting?: boolean; rebind?: boolean }
  | (TerminalTarget & { mode: TerminalExecutionMode; rebind?: boolean; saveDefault?: boolean })

export interface TerminalDispatchRequest {
  tapdKey?: string
  projectId: string
  target: TerminalTargetSelection
  writer: ReportWriter
  title: string
  description: string
  /** 是否自动确保生成 Vault 任务卡并把路径传给终端 AI */
  ensureCard?: boolean
  align?: { skipDesigns?: string[]; skipApis?: string[] }
}

export interface TerminalDispatchResult {
  session: ShellSession
  reused: boolean
  card: string | null
  warning?: string
}

export interface MulticaCommitRequest {
  files: string[]
  message: string
}

export interface MulticaCompleteResult {
  card: string | null
  commit: string | null
  /** 回填失败等非致命问题 */
  warning?: string
}

export interface WorktreeChange {
  path: string
  /** porcelain v1 的两位状态码，如 ` M`、`??` */
  code: string
}

export interface GitStashEntry {
  index: number
  ref: string
  age: string
  message: string
}

export interface TapdPrefs {
  disabledWorkspaces?: string[]
  /** 迭代 id → 仓库项目 id */
  iterationRepos?: Record<string, string>
  /** 无迭代的单子 key → 仓库项目 id */
  itemRepos?: Record<string, string>
}

export type TapdKind = 'story' | 'bug' | 'task'

export interface TapdItem {
  /** `${kind}:${id}` */
  key: string
  kind: TapdKind
  id: string
  workspaceId: string
  workspaceName: string
  title: string
  status: string
  statusLabel: string
  iterationId: string | null
  iterationName: string | null
  owners: string[]
  priority: string | null
  created?: string
  modified: string
  url: string
  /** 任务所属需求 */
  storyId?: string
  workitemTypeId?: string
}

export interface TapdWorkspace {
  id: string
  name: string
  enabled: boolean
}

export interface TapdBoard {
  user: string
  items: TapdItem[]
  workspaces: TapdWorkspace[]
  errors: { workspaceId: string; workspaceName: string; message: string }[]
  fetchedAt: number
}

export interface TapdTransition {
  to: string
  label: string
  /** 需要在 TAPD 中填写的必填字段；非空时不能在工作台流转 */
  blockedBy: string[]
}

/** 批量流转时，同一个状态名下各张单各自的目标状态码 */
export interface TapdBatchChoice {
  label: string
  targets: { key: string; to: string }[]
}

export interface TapdBatchResult {
  label: string
  succeeded: { key: string; result: TapdTransitionResult }[]
  failed: { key: string; message: string }[]
}

export interface AlignState {
  designs: { name: string; url: string }[]
  apis: { title: string; target: string; path: string; url: string }[]
  /** 描述里有、任务卡还没加入的链接 */
  detected: { kind: 'figma' | 'apifox'; url: string; name: string }[]
}

export interface TapdDetail {
  item: TapdItem
  description: string
  transitions: TapdTransition[]
  /** 已生成的任务卡（vault 相对路径） */
  card: string | null
}

export interface TapdStatus {
  hasToken: boolean
  /** 令牌来源说明，如「从 ~/.cursor/mcp.json 导入」 */
  source?: string
}

export type ReleaseAction = 'preview' | 'upload'

export type BuildChoice = { kind: 'script'; script: string } | { kind: 'npm' } | { kind: 'skip' }

export interface ReleaseEnv {
  script: string
  label: string
  hidden: boolean
}

export interface ReleaseInfo {
  /** 小程序根目录（含 project.config.json） */
  root: string
  /** 没有 build:weapp* 脚本，按原生项目处理（构建步骤为构建 npm） */
  native: boolean
  envs: ReleaseEnv[]
  /** 当前产物（或根目录）project.config.json 中的 appid */
  appid: string | null
  defaultVersion: string
  defaultDesc: string
  branch: string | null
  commit: LastCommit | null
  changes: number
}

export interface ReleaseRequest {
  projectId: string
  action: ReleaseAction
  build: BuildChoice
  version?: string
  desc?: string
  /** 确认上传时看到的 appid，构建后复核 */
  expectedAppid?: string | null
}

export type StepStatus = 'pending' | 'running' | 'ok' | 'failed' | 'skipped' | 'cancelled'

export type StepKind = 'build' | 'build-npm' | 'preview' | 'upload'

export interface ReleaseStep {
  kind: StepKind
  label: string
  status: StepStatus
  runId?: string
  startedAt?: number
  finishedAt?: number
}

export interface ReleaseJob {
  jobId: string
  projectId: string
  action: ReleaseAction
  status: 'running' | 'ok' | 'failed' | 'cancelled'
  steps: ReleaseStep[]
  startedAt: number
  finishedAt?: number
  appid?: string | null
  qrDataUrl?: string
  qrAt?: number
  /** 来自 --info-output 的 size.total */
  packageSize?: number
  upload?: { version: string; desc: string }
  error?: AppErrorInfo
}

export interface PrefsPatch extends Partial<Omit<Prefs, 'repos'>> {
  repos?: Record<string, RepoPrefs>
}

export type AgentProvider = 'cursor' | 'acp' | 'claude' | 'codex'
export type AgentChatMode = 'ask' | 'agent'

export interface AgentProviderInfo {
  id: AgentProvider
  label: string
  /** 当前是否可在 Chat Tab 中直接运行 */
  chatReady: boolean
  /** 当前是否可一键在终端 Tab 中启动 */
  terminalReady: boolean
  /** CLI 安装目录（如 cursor-agent 版本目录），用于跨 shell 直接启动 */
  installDir?: string
  reason?: string
}

export interface AgentToolCall {
  id: string
  name: string
  summary?: string
  status: 'running' | 'ok' | 'error'
}

export interface AgentChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  thinking?: string
  toolCalls?: AgentToolCall[]
  timestamp: number
  streaming?: boolean
}

export interface AgentModelOption {
  id: string
  label: string
  isDefault?: boolean
}

export interface AgentChatSession {
  id: string
  projectId: string
  cwd: string
  provider: AgentProvider
  mode: AgentChatMode
  /** 用户在聊天面板显式选择的模型 ID（null 表示 Auto / 默认） */
  selectedModel: string | null
  /** 实际运行时由 CLI 上报的模型名 */
  model: string | null
  remoteSessionId: string | null
  status: 'idle' | 'running' | 'error'
  error: string | null
  messages: AgentChatMessage[]
  createdAt: number
}

export type AgentChatEvent =
  | { type: 'session'; session: AgentChatSession }
  | { type: 'meta'; sessionId: string; model?: string; remoteSessionId?: string }
  | { type: 'thinking_delta'; sessionId: string; messageId: string; text: string }
  | { type: 'message_delta'; sessionId: string; messageId: string; text: string }
  | { type: 'message_replace'; sessionId: string; messageId: string; text: string }
  | { type: 'tool_call'; sessionId: string; messageId: string; tool: AgentToolCall }
  | { type: 'turn_done'; sessionId: string; messageId: string }
  | { type: 'error'; sessionId: string; messageId?: string; message: string }
  | { type: 'closed'; sessionId: string }
